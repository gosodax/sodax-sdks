import type { IntentRequestV2, IntentResponseV2 } from '@sodax/types';
import { SwapsApiError } from './errors.js';

const INTENT_BIGINT_FIELDS = [
  'intentId',
  'inputAmount',
  'minOutputAmount',
  'deadline',
  'srcChain',
  'dstChain',
] as const;

type IntentBigintField = (typeof INTENT_BIGINT_FIELDS)[number];

type SerializedIntentRequest = Omit<IntentRequestV2, IntentBigintField> & Record<IntentBigintField, string>;

const isIntentBigintField = (key: string): key is IntentBigintField =>
  (INTENT_BIGINT_FIELDS as readonly string[]).includes(key);

/** Converts the bigint fields to decimal strings. A `bigint` in any other field throws `VALIDATION_ERROR`. */
export function serializeIntentRequest(intent: IntentRequestV2 | IntentResponseV2): SerializedIntentRequest {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(intent)) {
    if (typeof value === 'bigint') {
      if (!isIntentBigintField(key)) {
        throw new SwapsApiError('VALIDATION_ERROR', `Unexpected bigint in IntentRequestV2 field "${key}"`, {
          endpoint: 'serializeIntentRequest',
        });
      }
      out[key] = value.toString();
    } else {
      out[key] = value;
    }
  }
  return out as SerializedIntentRequest;
}

/** `JSON.stringify` replacer that rejects `bigint`, catching a body that skipped {@link serializeIntentRequest}. */
export function rejectBigint(key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    throw new SwapsApiError('VALIDATION_ERROR', `Unexpected bigint at "${key || '<root>'}" in request body`);
  }
  return value;
}

/** Converts every nested `bigint` to a decimal string, for bodies whose chain-specific `tx` may carry them. */
export function serializeBigints(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(serializeBigints);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, serializeBigints(val)]));
  }
  return value;
}
