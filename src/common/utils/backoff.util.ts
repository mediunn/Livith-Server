export type JitterStrategy = 'none' | 'full' | 'equal';

/**
 * 지수 백오프 + Jitter: 동시에 실패한 요청들이 같은 시각에 재시도하는 것(Thundering Herd)을 막는다.
 * - none: baseDelay * 2^attempt
 * - full: 0 ~ 지수 값 사이 랜덤
 * - equal: 지수 값의 절반은 보장하고 나머지 절반만 랜덤
 */
export function computeBackoffDelay(
  attempt: number,
  baseDelay: number,
  jitter: JitterStrategy = 'full',
  maxDelay = Infinity,
): number {
  const base = Math.min(baseDelay * Math.pow(2, attempt), maxDelay);
  switch (jitter) {
    case 'none':
      return base;
    case 'equal':
      return base / 2 + Math.random() * (base / 2);
    case 'full':
    default:
      return Math.random() * base;
  }
}
