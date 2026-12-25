/** Submission may have succeeded. Use the existing operation's identifiers to recover it. */
export class IndeterminateOutcomeError<Recovery = unknown> extends Error {
  public readonly txHash?: string;
  public readonly trackingId?: string;
  public readonly recovery?: Recovery;

  constructor(message: string, options: { cause: unknown; txHash?: string; trackingId?: string; recovery?: Recovery }) {
    super(message, { cause: options.cause });
    this.name = 'IndeterminateOutcomeError';
    this.txHash = options.txHash;
    this.trackingId = options.trackingId;
    this.recovery = options.recovery;
  }
}

/** Identifies this error across separate SDK bundles. */
export function isIndeterminateOutcomeError(error: unknown): error is IndeterminateOutcomeError {
  return (
    error instanceof Error &&
    error.name === 'IndeterminateOutcomeError' &&
    'cause' in error &&
    (!('txHash' in error) || error.txHash === undefined || typeof error.txHash === 'string') &&
    (!('trackingId' in error) || error.trackingId === undefined || typeof error.trackingId === 'string')
  );
}

/**
 * The first IndeterminateOutcomeError in `error` or its `cause` chain, since wallet libraries and the SDK wrap it.
 * When there is one, check the original operation before sending again.
 */
export function findIndeterminateOutcomeError(error: unknown): IndeterminateOutcomeError | undefined {
  // No depth cap: a missed unknown outcome would be resent. The visited set stops cause loops.
  const seen = new Set<object>();
  let current = error;
  while (true) {
    if (isIndeterminateOutcomeError(current)) return current;
    if (current == null || typeof current !== 'object' || seen.has(current)) return undefined;
    seen.add(current);
    if (!('cause' in current)) return undefined;
    current = current.cause;
  }
}
