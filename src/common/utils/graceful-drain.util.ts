/**
 * Graceful shutdown 시 진행 중인 작업이 끝날 때까지 기다린다.
 * - isBusy()가 false가 되면 true 반환
 * - timeoutMs 안에 끝나지 않으면 false 반환 (호출 측에서 경고 로그)
 */
export async function waitForIdle(
  isBusy: () => boolean,
  options: { timeoutMs: number; pollMs?: number },
): Promise<boolean> {
  const deadline = Date.now() + options.timeoutMs;
  const pollMs = options.pollMs ?? 200;

  while (isBusy()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return true;
}
