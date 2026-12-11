/**
 * 재시도 대기 시간에 섞는 랜덤 방식
 * - none : delay = base * 2^attempt (고정)
 * - full : delay = random(0, base * 2^attempt)  ← AWS 권장 기본값
 * - equal: delay = base * 2^attempt / 2 + random(0, base * 2^attempt / 2) (최소 대기 보장)
 */
export type JitterStrategy = 'none' | 'full' | 'equal';

export interface BottleneckOptions {
  /** 최대 동시 실행 수(Token Bucket)*/
  maxConcurrent: number;
  /** 요청 시작 간 최소 간격 ms(Leaky Bucket) */
  minTime: number;
  /** 실패 시 최대 재시도 횟수 */
  maxRetries: number;
  /** 재시도 기본 대기 ms(지수 백오프: delay * 2^attempt) */
  retryDelay: number;
  /** 재시도 대기 시간 jitter 방식 (기본값: 'full') */
  jitter?: JitterStrategy;
  /** 재시도 가능한 에러인지 판단. 미제공 시 모든 에러 재시도 */
  isRetryable?: (err: unknown) => boolean;
  /** 재시도 직전 호출되는 콜백 (관측용) */
  onRetry?: (attempt: number) => void;
}

interface QueueItem {
  fn: () => Promise<any>;
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
}

/**
 * Bottlenect: Token Bucket(동시 실행 제한) + Leaky Bucket(요청 간격 제한)
 * + Selective Retry(지수 백오프 + Jitter)
 */
export class Bottleneck {
  private readonly queue: QueueItem[] = [];
  private running = 0;
  private lastStartTime = 0;
  private drainScheduled = false;

  constructor(private readonly options: BottleneckOptions) {}

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this.drain();
    });
  }

  private drain(): void {
    if (this.running >= this.options.maxConcurrent) return;
    if (this.queue.length === 0) return;

    const wait = this.options.minTime - (Date.now() - this.lastStartTime);
    if (wait > 0) {
      // 이미 예약된 타이머가 있으면 중복 생성 방지 (타이머 스톰 방지)
      if (!this.drainScheduled) {
        this.drainScheduled = true;
        setTimeout(() => {
          this.drainScheduled = false;
          this.drain();
        }, wait);
      }
      return;
    }

    const item = this.queue.shift()!;
    this.running++;
    this.lastStartTime = Date.now();

    this.execute(item).finally(() => {
      this.running--;
      this.drain();
    });
  }

  private async execute(item: QueueItem): Promise<void> {
    try {
      const result = await this.runWithRetry(item.fn);
      item.resolve(result);
    } catch (err) {
      item.reject(err);
    }
  }

  private async runWithRetry<T>(fn: () => Promise<T>, attempt = 0): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const retryable = this.options.isRetryable
        ? this.options.isRetryable(err)
        : true;
      if (!retryable || attempt >= this.options.maxRetries) throw err;
      const delay = this.computeDelay(attempt);
      this.options.onRetry?.(attempt);
      await new Promise((r) => setTimeout(r, delay));
      await this.waitForStartSlot();
      return this.runWithRetry(fn, attempt + 1);
    }
  }

  /**
   * 재시도도 drain()과 같은 lastStartTime을 공유해 minTime 간격을 지킨다.
   * 슬롯을 먼저 예약한 뒤 기다려서 동시 재시도끼리도 간격이 유지된다.
   */
  private async waitForStartSlot(): Promise<void> {
    const now = Date.now();
    const startAt = Math.max(now, this.lastStartTime + this.options.minTime);
    this.lastStartTime = startAt;
    const wait = startAt - now;
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  /**
   * 지수 백오프 + Jitter: 동시에 실패한 요청들이 같은 시각에 재시도하는 것(Thundering Herd)을 막는다.
   */
  private computeDelay(attempt: number): number {
    const base = this.options.retryDelay * Math.pow(2, attempt);
    switch (this.options.jitter ?? 'full') {
      case 'none':
        return base;
      case 'equal':
        return base / 2 + Math.random() * (base / 2);
      case 'full':
      default:
        return Math.random() * base;
    }
  }

  /** 대기 중인 요청 수 (디버그용) */
  pendingCount(): number {
    return this.queue.length;
  }
}
