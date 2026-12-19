/** Throws `Invariant failed: <message>` like `tiny-invariant` in development builds. */
export function invariant(condition: unknown, message?: string): asserts condition {
  if (condition) return;
  throw new Error(message ? `Invariant failed: ${message}` : 'Invariant failed');
}
