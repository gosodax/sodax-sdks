import { NotFoundError } from '@sodax/stellar-sdk';

/** 404 vs transport failure; the structural fallback covers duplicate SDK copies where `instanceof` fails. */
export function isHorizonNotFound(error: unknown): boolean {
  if (error instanceof NotFoundError) return true;
  const status = (error as { response?: { status?: unknown } } | null | undefined)?.response?.status;
  return status === 404;
}

export { parseToStroops } from '../../delivery/stellar-destination.js';
