import { BridgeApiError } from './errors.js';

/**
 * `JSON.stringify` replacer that rejects `bigint`: bridge amounts travel as decimal strings, so one here is a caller
 * bug.
 */
export function rejectBigint(key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    throw new BridgeApiError('VALIDATION_ERROR', `Unexpected bigint at "${key || '<root>'}" in request body`);
  }
  return value;
}
