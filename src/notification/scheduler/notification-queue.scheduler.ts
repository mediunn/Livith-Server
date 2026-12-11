import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { NotificationService } from '../service/notification.service';
import { Cron } from '@nestjs/schedule';
import {
  CONCERT_NOTIFICATION_EVENT_TYPE,
  CONCERT_NOTIFICATION_EVENT_TYPE_TO_UPDATE_TYPE,
} from '../constants/notification.constants';
import { SchedulerMetricsService } from '../../metrics/scheduler-metrics.service';
import { InstrumentJob } from '../../metrics/instrument-job.decorator';
import { waitForIdle } from '../../common/utils/graceful-drain.util';
import { computeBackoffDelay } from '../../common/utils/backoff.util';
import { QueueStatus } from '@prisma/client';
import { PartialDispatchError } from '../errors/partial-dispatch.error';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Counter, Gauge } from 'prom-client';

type QueueOutcome =
  | 'sent'
  | 'unhandled'
  | 'retry'
  | 'dead'
  | 'partial'
  | 'stale';

type QueueRow = {
  id: number;
  concertId: number;
  eventType: string;
  attempts: number;
};

@Injectable()
export class NotificationQueueScheduler implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationQueueScheduler.name);

  // 24h 이상 미처리된 큐 행은 발송하지 않고 폐기(스케줄러 장기 중단 시 적체 폭발 방지)
  private static readonly STALE_MS = 24 * 60 * 60 * 1000;

  // 이전 틱 미완료 시 동시 실행 방지(같은 배치 중복 처리 차단)
  private isRunning = false;

  private shuttingDown = false;

  // systemd TimeoutStopSec(기본 90초)보다 짧게
  private static readonly SHUTDOWN_WAIT_MS = 30_000;

  // 최초 시도 포함 최대 시도 횟수. 넘으면 DEAD로 옮긴다
  static readonly MAX_ATTEMPTS = 5;
  // 재시도 간격: 1분 → 2분 → 4분 → 8분 (equal jitter로 절반은 보장)
  private static readonly RETRY_BASE_MS = 60_000;
  private static readonly RETRY_MAX_MS = 30 * 60_000;
  private static readonly LAST_ERROR_MAX_LENGTH = 500;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationService: NotificationService,
    readonly schedulerMetrics: SchedulerMetricsService,
    @InjectMetric('notification_queue_outcome_total')
    private readonly outcomeCounter: Counter<string>,
    @InjectMetric('notification_queue_pending')
    private readonly pendingGauge: Gauge<string>,
    @InjectMetric('notification_queue_oldest_pending_seconds')
    private readonly oldestPendingGauge: Gauge<string>,
  ) {}

  @InstrumentJob('notification_queue_processor')
  @Cron('*/1 * * * *', { timeZone: 'Asia/Seoul' })
  async processQueue(): Promise<number> {
    if (this.shuttingDown) return 0;
    if (this.isRunning) {
      this.logger.warn('NotificationQueue: 이전 실행 진행 중 → 이번 틱 skip');
      return 0;
    }
    this.isRunning = true;

    try {
      const rows = await this.prisma.concertNotificationQueue.findMany({
        where: {
          status: QueueStatus.PENDING,
          // 구버전 작업자가 처리한 행(processed=true)은 다시 발송하지 않는다
          processed: false,
          nextRetryAt: { lte: new Date() },
        },
        orderBy: { id: 'asc' },
        take: 50,
      });

      if (rows.length === 0) {
        await this.refreshBacklogGauges();
        return 0;
      }

      const staleBefore = new Date(
        Date.now() - NotificationQueueScheduler.STALE_MS,
      );
      let handled = 0;
      let discarded = 0;
      let retried = 0;
      let dead = 0;
      let completed = 0;

      for (const row of rows) {
        // 종료 중이면 남은 행은 PENDING으로 두고 다음 기동 때 처리
        if (this.shuttingDown) break;

        // 오래된 백로그는 발송 없이 폐기
        if (row.createdAt && new Date(row.createdAt) < staleBefore) {
          await this.markDone(row.id);
          this.recordOutcome('stale', row);
          discarded++;
          completed++;
          continue;
        }

        try {
          const sent = await this.dispatch(row);
          await this.markDone(row.id);
          this.recordOutcome(sent ? 'sent' : 'unhandled', row);
          handled++;
        } catch (err) {
          const result = await this.handleFailure(row, err);
          if (result === 'RETRY') retried++;
          if (result === QueueStatus.DEAD) dead++;
        }
        completed++;
      }

      this.logger.log(
        `NotificationQueue: handled=${handled} discarded(stale)=${discarded} retried=${retried} dead=${dead} completed=${completed} total=${rows.length}`,
      );
      await this.refreshBacklogGauges();
      return completed;
    } finally {
      this.isRunning = false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    const idle = await waitForIdle(() => this.isRunning, {
      timeoutMs: NotificationQueueScheduler.SHUTDOWN_WAIT_MS,
    });
    if (!idle) {
      this.logger.warn(
        'NotificationQueue: 종료 대기 시간 초과, 진행 중 배치를 남기고 종료',
      );
    }
  }

  private async dispatch(row: QueueRow): Promise<boolean> {
    if (row.eventType === CONCERT_NOTIFICATION_EVENT_TYPE.ARTIST_CONCERT_OPEN) {
      await this.notificationService.sendArtistConcertOpenNotification(
        row.concertId,
      );
      return true;
    }

    if (row.eventType.startsWith('CONCERT_INFO_UPDATE')) {
      const updateType =
        CONCERT_NOTIFICATION_EVENT_TYPE_TO_UPDATE_TYPE[row.eventType];
      if (updateType) {
        await this.notificationService.sendConcertInfoUpdateNotification(
          row.concertId,
          updateType,
        );
        return true;
      }
    }

    // 매칭/매핑 안 되는 eventType — 조용히 폐기하지 말고 가시화
    this.logger.warn(
      `NotificationQueue id=${row.id} unhandled eventType=${row.eventType} → 폐기`,
    );
    return false;
  }

  /**
   * 실패한 행을 재시도 대기(PENDING)나 DEAD로 옮긴다.
   * 일부 유저에게 이미 발송된 경우는 중복 발송을 막기 위해 재시도하지 않고 DONE 처리한다.
   */
  private async handleFailure(
    row: QueueRow,
    err: unknown,
  ): Promise<'RETRY' | QueueStatus> {
    const message = err instanceof Error ? err.message : String(err);
    const lastError = message.slice(
      0,
      NotificationQueueScheduler.LAST_ERROR_MAX_LENGTH,
    );

    if (err instanceof PartialDispatchError) {
      this.logger.warn(
        `NotificationQueue id=${row.id} 일부 발송 후 실패, 중복 방지를 위해 재시도 안 함: ${message}`,
      );
      await this.markDone(row.id, lastError);
      this.recordOutcome('partial', row);
      return QueueStatus.DONE;
    }

    const attempts = row.attempts + 1;
    if (attempts >= NotificationQueueScheduler.MAX_ATTEMPTS) {
      this.logger.error(
        `NotificationQueue id=${row.id} ${attempts}회 실패로 DEAD 처리 (concertId=${row.concertId}, eventType=${row.eventType}): ${message}`,
      );
      await this.prisma.concertNotificationQueue.update({
        where: { id: row.id },
        data: {
          status: QueueStatus.DEAD,
          processed: true,
          attempts,
          lastError,
        },
      });
      this.recordOutcome('dead', row);
      return QueueStatus.DEAD;
    }

    const delay = computeBackoffDelay(
      attempts - 1,
      NotificationQueueScheduler.RETRY_BASE_MS,
      'equal',
      NotificationQueueScheduler.RETRY_MAX_MS,
    );
    this.logger.warn(
      `NotificationQueue id=${row.id} 실패 (${attempts}/${NotificationQueueScheduler.MAX_ATTEMPTS}), ${Math.round(delay / 1000)}초 뒤 재시도: ${message}`,
    );
    await this.prisma.concertNotificationQueue.update({
      where: { id: row.id },
      data: {
        attempts,
        lastError,
        nextRetryAt: new Date(Date.now() + delay),
      },
    });
    this.recordOutcome('retry', row);
    return 'RETRY';
  }

  private recordOutcome(result: QueueOutcome, row: QueueRow): void {
    this.outcomeCounter.inc({ result, event_type: row.eventType });
  }

  /** 대기 행 수와 가장 오래된 대기 시간을 갱신한다. 실패해도 큐 처리에는 영향을 주지 않는다 */
  private async refreshBacklogGauges(): Promise<void> {
    try {
      const [pending, oldest] = await Promise.all([
        this.prisma.concertNotificationQueue.count({
          where: { status: QueueStatus.PENDING, processed: false },
        }),
        this.prisma.concertNotificationQueue.findFirst({
          where: { status: QueueStatus.PENDING, processed: false },
          orderBy: { id: 'asc' },
          select: { createdAt: true },
        }),
      ]);
      this.pendingGauge.set(pending);
      this.oldestPendingGauge.set(
        oldest ? (Date.now() - oldest.createdAt.getTime()) / 1000 : 0,
      );
    } catch (err) {
      this.logger.warn(
        `NotificationQueue 대기 지표 갱신 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // processed는 legacy(v4) 서버와의 호환을 위해 status와 같이 맞춘다
  private async markDone(id: number, lastError?: string): Promise<void> {
    await this.prisma.concertNotificationQueue.update({
      where: { id },
      data: { status: QueueStatus.DONE, processed: true, lastError },
    });
  }
}
