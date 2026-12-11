import { computeBackoffDelay } from './backoff.util';

describe('computeBackoffDelay', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('none: 지수적으로 늘어난다', () => {
    expect(computeBackoffDelay(0, 100, 'none')).toBe(100);
    expect(computeBackoffDelay(3, 100, 'none')).toBe(800);
  });

  it('maxDelay를 넘지 않는다', () => {
    expect(computeBackoffDelay(10, 100, 'none', 1_000)).toBe(1_000);
  });

  it('equal: 지수 값의 절반은 보장한다', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(computeBackoffDelay(2, 100, 'equal')).toBe(200);
  });

  it('full: 0 ~ 지수 값 사이', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(computeBackoffDelay(2, 100)).toBe(200);
  });
});
