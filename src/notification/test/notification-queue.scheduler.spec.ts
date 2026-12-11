import { Test, TestingModule } from '@nestjs/testing';
import { NotificationQueueScheduler } from '../scheduler/notification-queue.scheduler';
import { PrismaService } from 'prisma/prisma.service';
import { NotificationService } from '../service/notification.service';
import { ConcertInfoUpdateType } from '../enums/concert-info-update-type.enum';
import { SchedulerMetricsService } from 'src/metrics/scheduler-metrics.service';
import { PartialDispatchError } from '../errors/partial-dispatch.error';
import { getToken } from '@willsoto/nestjs-prometheus';

describe('NotificationQueueScheduler', () => {
  let scheduler: NotificationQueueScheduler;
  let notificationService: NotificationService;

  const mockPrisma = {
    concertNotificationQueue: {
      findMany: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };

  const mockOutcomeCounter = { inc: jest.fn() };
  const mockPendingGauge = { set: jest.fn() };
  const mockOldestPendingGauge = { set: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationQueueScheduler,
        { provide: PrismaService, useValue: mockPrisma },
        {
          provide: getToken('notification_queue_outcome_total'),
          useValue: mockOutcomeCounter,
        },
        {
          provide: getToken('notification_queue_pending'),
          useValue: mockPendingGauge,
        },
        {
          provide: getToken('notification_queue_oldest_pending_seconds'),
          useValue: mockOldestPendingGauge,
        },
        {
          provide: SchedulerMetricsService,
          useValue: {
            executionCounter: { inc: jest.fn() },
            durationHistogram: {
              startTimer: jest.fn().mockReturnValue(() => {}),
            },
            successCounter: { inc: jest.fn() },
            failureCounter: { inc: jest.fn() },
            itemsProcessed: { inc: jest.fn() },
            lastSuccessTimestamp: { set: jest.fn() },
          },
        },
        {
          provide: NotificationService,
          useValue: {
            sendArtistConcertOpenNotification: jest
              .fn()
              .mockResolvedValue({ sent: 1, failed: 0 }),
            sendConcertInfoUpdateNotification: jest
              .fn()
              .mockResolvedValue({ sent: 1, failed: 0 }),
          },
        },
      ],
    }).compile();

    scheduler = module.get(NotificationQueueScheduler);
    notificationService = module.get(NotificationService);
    jest.clearAllMocks();
    mockPrisma.concertNotificationQueue.update.mockResolvedValue({});
    mockPrisma.concertNotificationQueue.count.mockResolvedValue(0);
    mockPrisma.concertNotificationQueue.findFirst.mockResolvedValue(null);
  });

  it('ARTIST_CONCERT_OPEN 큐 행이면 sendArtistConcertOpenNotification 호출 후 processed=true', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 1,
        concertId: 10,
        eventType: 'ARTIST_CONCERT_OPEN',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendArtistConcertOpenNotification,
    ).toHaveBeenCalledWith(10);
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('CONCERT_INFO_UPDATE_CONCERT_DETAIL 큐 행이면 updateType=CONCERT_DETAIL로 호출', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 2,
        concertId: 20,
        eventType: 'CONCERT_INFO_UPDATE_CONCERT_DETAIL',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendConcertInfoUpdateNotification,
    ).toHaveBeenCalledWith(20, ConcertInfoUpdateType.CONCERT_DETAIL);
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('CONCERT_INFO_UPDATE_SETLIST 큐 행이면 updateType=SETLIST로 호출', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 3,
        concertId: 30,
        eventType: 'CONCERT_INFO_UPDATE_SETLIST',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendConcertInfoUpdateNotification,
    ).toHaveBeenCalledWith(30, ConcertInfoUpdateType.SETLIST);
  });

  it('CONCERT_INFO_UPDATE_MD_INFO 큐 행이면 updateType=MD_INFO로 호출', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 4,
        concertId: 40,
        eventType: 'CONCERT_INFO_UPDATE_MD_INFO',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendConcertInfoUpdateNotification,
    ).toHaveBeenCalledWith(40, ConcertInfoUpdateType.MD_INFO);
  });

  it('CONCERT_INFO_UPDATE_SCHEDULE 큐 행이면 updateType=SCHEDULE로 호출', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 5,
        concertId: 50,
        eventType: 'CONCERT_INFO_UPDATE_SCHEDULE',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendConcertInfoUpdateNotification,
    ).toHaveBeenCalledWith(50, ConcertInfoUpdateType.SCHEDULE);
  });

  it('CONCERT_INFO_UPDATE_TICKET 큐 행이면 updateType=TICKET로 호출', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 6,
        concertId: 60,
        eventType: 'CONCERT_INFO_UPDATE_TICKET',
        processed: false,
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendConcertInfoUpdateNotification,
    ).toHaveBeenCalledWith(60, ConcertInfoUpdateType.TICKET);
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 6 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('24h 초과 미처리 행은 발송 없이 폐기(processed=true)', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      {
        id: 7,
        concertId: 70,
        eventType: 'ARTIST_CONCERT_OPEN',
        processed: false,
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendArtistConcertOpenNotification,
    ).not.toHaveBeenCalled();
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('미인식 eventType 은 발송 없이 폐기되지만 processed=true (조용한 드롭 방지 로깅)', async () => {
    const warnSpy = jest
      .spyOn((scheduler as any).logger, 'warn')
      .mockImplementation(() => undefined);
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      { id: 8, concertId: 80, eventType: 'UNKNOWN_EVENT', processed: false },
    ]);

    await scheduler.processQueue();

    expect(
      notificationService.sendArtistConcertOpenNotification,
    ).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('unhandled eventType=UNKNOWN_EVENT'),
    );
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('이전 실행 진행 중이면 이번 틱은 skip (오버랩 가드)', async () => {
    let release: (v: unknown[]) => void;
    const pending = new Promise<unknown[]>((r) => {
      release = r;
    });
    mockPrisma.concertNotificationQueue.findMany.mockReturnValueOnce(pending);

    const first = scheduler.processQueue();
    const second = await scheduler.processQueue(); // 진행 중 → skip

    expect(second).toBe(0);

    release([]);
    await first;
    expect(mockPrisma.concertNotificationQueue.findMany).toHaveBeenCalledTimes(
      1,
    );
  });

  it('모든 행을 처리하면 처리한 행 수를 반환한다', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      { id: 1, concertId: 10, eventType: 'ARTIST_CONCERT_OPEN' },
      { id: 2, concertId: 11, eventType: 'ARTIST_CONCERT_OPEN' },
    ]);

    await expect(scheduler.processQueue()).resolves.toBe(2);
  });

  it('종료로 중단하면 실제로 처리한 행 수만 반환하고 남은 행은 건드리지 않는다', async () => {
    mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
      { id: 1, concertId: 10, eventType: 'ARTIST_CONCERT_OPEN' },
      { id: 2, concertId: 11, eventType: 'ARTIST_CONCERT_OPEN' },
      { id: 3, concertId: 12, eventType: 'ARTIST_CONCERT_OPEN' },
    ]);

    // 첫 행 발송 중에 종료 신호가 들어온 상황
    (
      notificationService.sendArtistConcertOpenNotification as jest.Mock
    ).mockImplementationOnce(async () => {
      void scheduler.onModuleDestroy();
      return { sent: 1, failed: 0 };
    });

    await expect(scheduler.processQueue()).resolves.toBe(1);
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { status: 'DONE', processed: true },
    });
  });

  it('종료 중에는 새 틱을 실행하지 않는다', async () => {
    await scheduler.onModuleDestroy();

    await expect(scheduler.processQueue()).resolves.toBe(0);
    expect(mockPrisma.concertNotificationQueue.findMany).not.toHaveBeenCalled();
  });

  describe('재시도와 DLQ', () => {
    const failingRow = (attempts: number) => ({
      id: 9,
      concertId: 90,
      eventType: 'ARTIST_CONCERT_OPEN',
      attempts,
    });

    beforeEach(() => {
      jest
        .spyOn((scheduler as any).logger, 'warn')
        .mockImplementation(() => undefined);
      jest
        .spyOn((scheduler as any).logger, 'error')
        .mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('재시도 시각이 된 PENDING 행만 조회한다', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([]);

      await scheduler.processQueue();

      expect(mockPrisma.concertNotificationQueue.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: 'PENDING',
            processed: false,
            nextRetryAt: { lte: expect.any(Date) },
          },
        }),
      );
    });

    it('발송 실패하면 attempts를 올리고 백오프 뒤로 재시도를 미룬다', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0); // equal jitter 최소값
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockRejectedValueOnce(new Error('DB 장애'));
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        failingRow(1),
      ]);

      const before = Date.now();
      await scheduler.processQueue();

      const call = mockPrisma.concertNotificationQueue.update.mock.calls[0][0];
      expect(call.where).toEqual({ id: 9 });
      expect(call.data).toMatchObject({ attempts: 2, lastError: 'DB 장애' });
      expect(call.data.status).toBeUndefined();
      // 2번째 시도 실패 → 기본 2분, equal jitter 최소값은 1분
      expect(call.data.nextRetryAt.getTime() - before).toBeGreaterThanOrEqual(
        60_000,
      );
    });

    it('최대 시도 횟수에 도달하면 DEAD로 옮긴다', async () => {
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockRejectedValueOnce(new Error('DB 장애'));
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        failingRow(NotificationQueueScheduler.MAX_ATTEMPTS - 1),
      ]);

      await scheduler.processQueue();

      expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
        where: { id: 9 },
        data: {
          status: 'DEAD',
          processed: true,
          attempts: NotificationQueueScheduler.MAX_ATTEMPTS,
          lastError: 'DB 장애',
        },
      });
    });

    it('일부 유저에게 발송된 뒤 실패하면 중복 방지를 위해 재시도하지 않는다', async () => {
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockRejectedValueOnce(
        new PartialDispatchError(500, new Error('FCM 장애')),
      );
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        failingRow(0),
      ]);

      await scheduler.processQueue();

      expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
        where: { id: 9 },
        data: expect.objectContaining({ status: 'DONE', processed: true }),
      });
      const data =
        mockPrisma.concertNotificationQueue.update.mock.calls[0][0].data;
      expect(data.attempts).toBeUndefined();
    });

    it('한 행이 실패해도 다음 행은 계속 처리한다', async () => {
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockRejectedValueOnce(new Error('DB 장애'));
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        failingRow(0),
        {
          id: 10,
          concertId: 100,
          eventType: 'ARTIST_CONCERT_OPEN',
          attempts: 0,
        },
      ]);

      await expect(scheduler.processQueue()).resolves.toBe(2);
      expect(mockPrisma.concertNotificationQueue.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { status: 'DONE', processed: true },
      });
    });
  });

  describe('메트릭', () => {
    beforeEach(() => {
      jest
        .spyOn((scheduler as any).logger, 'warn')
        .mockImplementation(() => undefined);
      jest
        .spyOn((scheduler as any).logger, 'error')
        .mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('행마다 처리 결과를 event_type과 함께 센다', async () => {
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockResolvedValueOnce({ sent: 1, failed: 0 });
      (
        notificationService.sendArtistConcertOpenNotification as jest.Mock
      ).mockRejectedValueOnce(new Error('DB 장애'));
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        { id: 1, concertId: 10, eventType: 'ARTIST_CONCERT_OPEN', attempts: 0 },
        { id: 2, concertId: 20, eventType: 'ARTIST_CONCERT_OPEN', attempts: 0 },
        {
          id: 3,
          concertId: 30,
          eventType: 'ARTIST_CONCERT_OPEN',
          attempts: 0,
          createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        },
      ]);

      await scheduler.processQueue();

      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'sent',
        event_type: 'ARTIST_CONCERT_OPEN',
      });
      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'retry',
        event_type: 'ARTIST_CONCERT_OPEN',
      });
      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'stale',
        event_type: 'ARTIST_CONCERT_OPEN',
      });
    });

    it('DEAD와 일부 발송 실패도 각각 센다', async () => {
      (notificationService.sendArtistConcertOpenNotification as jest.Mock)
        .mockRejectedValueOnce(new Error('DB 장애'))
        .mockRejectedValueOnce(
          new PartialDispatchError(10, new Error('FCM 장애')),
        );
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        {
          id: 1,
          concertId: 10,
          eventType: 'ARTIST_CONCERT_OPEN',
          attempts: NotificationQueueScheduler.MAX_ATTEMPTS - 1,
        },
        { id: 2, concertId: 20, eventType: 'ARTIST_CONCERT_OPEN', attempts: 0 },
      ]);

      await scheduler.processQueue();

      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'dead',
        event_type: 'ARTIST_CONCERT_OPEN',
      });
      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'partial',
        event_type: 'ARTIST_CONCERT_OPEN',
      });
    });

    it('처리할 행이 없어도 대기 지표를 갱신한다', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([]);
      mockPrisma.concertNotificationQueue.count.mockResolvedValue(3);
      mockPrisma.concertNotificationQueue.findFirst.mockResolvedValue({
        createdAt: new Date(Date.now() - 120_000),
      });

      await scheduler.processQueue();

      expect(mockPendingGauge.set).toHaveBeenCalledWith(3);
      const oldest = mockOldestPendingGauge.set.mock.calls[0][0];
      expect(oldest).toBeGreaterThanOrEqual(120);
      expect(oldest).toBeLessThan(130);
    });

    it('대기 행이 없으면 가장 오래된 대기 시간은 0', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([]);

      await scheduler.processQueue();

      expect(mockPendingGauge.set).toHaveBeenCalledWith(0);
      expect(mockOldestPendingGauge.set).toHaveBeenCalledWith(0);
    });

    it('지표 갱신이 실패해도 큐 처리 결과는 그대로 반환한다', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        { id: 1, concertId: 10, eventType: 'ARTIST_CONCERT_OPEN', attempts: 0 },
      ]);
      mockPrisma.concertNotificationQueue.count.mockRejectedValueOnce(
        new Error('DB 장애'),
      );

      await expect(scheduler.processQueue()).resolves.toBe(1);
    });

    it('처리할 수 없는 eventType은 sent가 아니라 unhandled로 센다', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([
        { id: 1, concertId: 10, eventType: 'UNKNOWN_EVENT', attempts: 0 },
      ]);

      await scheduler.processQueue();

      expect(mockOutcomeCounter.inc).toHaveBeenCalledWith({
        result: 'unhandled',
        event_type: 'UNKNOWN_EVENT',
      });
      expect(mockOutcomeCounter.inc).not.toHaveBeenCalledWith(
        expect.objectContaining({ result: 'sent' }),
      );
    });

    it('대기 지표는 구버전이 처리한 행(processed=true)을 빼고 센다', async () => {
      mockPrisma.concertNotificationQueue.findMany.mockResolvedValue([]);

      await scheduler.processQueue();

      expect(mockPrisma.concertNotificationQueue.count).toHaveBeenCalledWith({
        where: { status: 'PENDING', processed: false },
      });
      expect(
        mockPrisma.concertNotificationQueue.findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'PENDING', processed: false },
        }),
      );
    });
  });
});
