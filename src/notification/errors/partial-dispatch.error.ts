/**
 * 푸시 발송이 일부 배치까지 나간 뒤 실패한 경우.
 * 다시 보내면 이미 받은 유저에게 중복 발송되므로 재시도하지 않는다.
 */
export class PartialDispatchError extends Error {
  constructor(
    readonly sent: number,
    readonly original: unknown,
  ) {
    super(
      `일부 발송 후 실패 (sent=${sent}): ${original instanceof Error ? original.message : String(original)}`,
    );
    this.name = 'PartialDispatchError';
  }
}
