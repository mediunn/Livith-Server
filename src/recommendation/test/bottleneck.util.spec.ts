import { Bottleneck } from '../utils/bottleneck.util';

describe('Bottleneck', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('maxConcurrent', () => {
    it('동시 실행 수를 maxConcurrent로 제한', async () => {
      let running = 0;
      let maxRunning = 0;

      const bottleneck = new Bottleneck({
        maxConcurrent: 2,
        minTime: 0,
        maxRetries: 0,
        retryDelay: 0,
      });

      const fn = () =>
        new Promise<void>((resolve) => {
          running++;
          maxRunning = Math.max(maxRunning, running);
          setTimeout(() => {
            running--;
            resolve();
          }, 50);
        });

      const promises = [
        bottleneck.schedule(fn),
        bottleneck.schedule(fn),
        bottleneck.schedule(fn),
      ];

      await jest.runAllTimersAsync();
      await Promise.all(promises);

      expect(maxRunning).toBeLessThanOrEqual(2);
    });
  });

  describe('minTime', () => {
    it('요청 시작 간격이 minTime 이상', async () => {
      const startTimes: number[] = [];

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 200,
        maxRetries: 0,
        retryDelay: 0,
      });

      const fn = () =>
        new Promise<void>((resolve) => {
          startTimes.push(Date.now());
          resolve();
        });

      const promises = [
        bottleneck.schedule(fn),
        bottleneck.schedule(fn),
        bottleneck.schedule(fn),
      ];

      await jest.runAllTimersAsync();
      await Promise.all(promises);

      for (let i = 1; i < startTimes.length; i++) {
        expect(startTimes[i] - startTimes[i - 1]).toBeGreaterThanOrEqual(200);
      }
    });
  });

  describe('retry', () => {
    it('실패 시 maxRetries 횟수만큼 재시도', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 2,
        retryDelay: 100,
      });

      // reject handler를 먼저 등록 후 타이머 실행 (unhandled rejection 방지)
      const assertion = expect(bottleneck.schedule(fn)).rejects.toThrow('fail');
      await jest.runAllTimersAsync();
      await assertion;

      // 최초 1회 + 재시도 2회 = 총 3회
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('재시도 중 성공하면 결과 반환', async () => {
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('ok');

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 2,
        retryDelay: 100,
      });

      const promise = bottleneck.schedule(fn);
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('지수 백오프(jitter: none): retryDelay * 2^attempt 간격으로 재시도', async () => {
      const delays: number[] = [];
      let lastTime = Date.now();

      const fn = jest.fn().mockImplementation(() => {
        delays.push(Date.now() - lastTime);
        lastTime = Date.now();
        return Promise.reject(new Error('fail'));
      });

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 2,
        retryDelay: 100,
        jitter: 'none',
      });

      const assertion = bottleneck.schedule(fn).catch(() => {});
      await jest.runAllTimersAsync();
      await assertion;

      // 1차 재시도: 100ms, 2차 재시도: 200ms
      expect(delays[1]).toBeGreaterThanOrEqual(100);
      expect(delays[2]).toBeGreaterThanOrEqual(200);
    });
    function recordRetryDelays(jitter: 'full' | 'equal') {
      const delays: number[] = [];
      let lastTime = Date.now();
      const fn = jest.fn().mockImplementation(() => {
        delays.push(Date.now() - lastTime);
        lastTime = Date.now();
        return Promise.reject(new Error('fail'));
      });
      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 2,
        retryDelay: 100,
        jitter,
      });
      const done = bottleneck.schedule(fn).catch(() => {});
      return { delays, done };
    }

    it('jitter: full(기본값)이면 0 ~ retryDelay * 2^attempt 사이 랜덤 대기', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0.5);

      const { delays, done } = recordRetryDelays('full');
      await jest.runAllTimersAsync();
      await done;

      // random=0.5 → 1차: 100*0.5=50ms, 2차: 200*0.5=100ms
      expect(delays[1]).toBe(50);
      expect(delays[2]).toBe(100);
      jest.restoreAllMocks();
    });

    it('jitter: equal이면 최소 절반은 대기를 보장', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0);

      const { delays, done } = recordRetryDelays('equal');
      await jest.runAllTimersAsync();
      await done;

      // random=0 → 1차: 100/2=50ms, 2차: 200/2=100ms
      expect(delays[1]).toBe(50);
      expect(delays[2]).toBe(100);
      jest.restoreAllMocks();
    });

    it('isRetryable: false인 에러는 maxRetries 무시하고 즉시 reject', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('not retryable'));

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 3,
        retryDelay: 100,
        isRetryable: () => false,
      });

      const assertion = expect(bottleneck.schedule(fn)).rejects.toThrow(
        'not retryable',
      );
      await jest.runAllTimersAsync();
      await assertion;

      expect(fn).toHaveBeenCalledTimes(1); // 재시도 없이 1회만
    });

    it('isRetryable: 특정 에러만 재시도', async () => {
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('rate limit'))
        .mockResolvedValueOnce('ok');

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 2,
        retryDelay: 100,
        isRetryable: (err) =>
          err instanceof Error && err.message === 'rate limit',
      });

      const promise = bottleneck.schedule(fn);
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('maxRetries: 0이면 재시도 없이 즉시 reject', async () => {
      const fn = jest.fn().mockRejectedValue(new Error('fail'));

      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 0,
        retryDelay: 0,
      });

      const assertion = expect(bottleneck.schedule(fn)).rejects.toThrow('fail');
      await jest.runAllTimersAsync();
      await assertion;

      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  describe('queue', () => {
    it('정상 실행 후 결과 반환', async () => {
      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 0,
        retryDelay: 0,
      });

      const promise = bottleneck.schedule(() => Promise.resolve('hello'));
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toBe('hello');
    });

    it('대기 중인 요청 수를 pendingCount()로 확인', async () => {
      const bottleneck = new Bottleneck({
        maxConcurrent: 1,
        minTime: 0,
        maxRetries: 0,
        retryDelay: 0,
      });

      let resolveFirst: () => void;
      const blocking = new Promise<void>((r) => {
        resolveFirst = r;
      });

      bottleneck.schedule(() => blocking);
      bottleneck.schedule(() => Promise.resolve());
      bottleneck.schedule(() => Promise.resolve());

      // 첫 번째가 실행 중, 나머지 2개 대기
      expect(bottleneck.pendingCount()).toBe(2);

      resolveFirst!();
      await jest.runAllTimersAsync();
    });
  });

  describe('retry + minTime', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('jitter로 대기가 짧아져도 재시도는 minTime 간격 뒤에 시작한다', async () => {
      // LastFM과 같은 설정: minTime 200ms, retryDelay 500ms, full jitter
      jest.spyOn(Math, 'random').mockReturnValue(0.1); // 1차 대기 = 50ms
      const startTimes: number[] = [];
      const fn = jest
        .fn()
        .mockImplementationOnce(async () => {
          startTimes.push(Date.now());
          throw new Error('rate limit');
        })
        .mockImplementationOnce(async () => {
          startTimes.push(Date.now());
          return 'ok';
        });

      const bottleneck = new Bottleneck({
        maxConcurrent: 3,
        minTime: 200,
        maxRetries: 2,
        retryDelay: 500,
      });

      const promise = bottleneck.schedule(fn);
      await jest.runAllTimersAsync();

      await expect(promise).resolves.toBe('ok');
      expect(startTimes[1] - startTimes[0]).toBeGreaterThanOrEqual(200);
    });

    it('동시에 재시도하는 요청들도 서로 minTime 간격을 지킨다', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0); // jitter 대기 0ms
      const startTimes: number[] = [];
      const makeFn = () =>
        jest
          .fn()
          .mockImplementationOnce(async () => {
            startTimes.push(Date.now());
            throw new Error('rate limit');
          })
          .mockImplementationOnce(async () => {
            startTimes.push(Date.now());
            return 'ok';
          });

      const bottleneck = new Bottleneck({
        maxConcurrent: 3,
        minTime: 100,
        maxRetries: 1,
        retryDelay: 100,
      });

      const all = Promise.all([
        bottleneck.schedule(makeFn()),
        bottleneck.schedule(makeFn()),
        bottleneck.schedule(makeFn()),
      ]);
      await jest.runAllTimersAsync();
      await all;

      const sorted = [...startTimes].sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(100);
      }
    });
  });
});
