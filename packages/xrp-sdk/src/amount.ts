import { concatBytes } from '@noble/hashes/utils';
import { BigNumber } from 'bignumber.js';
import { isRecord, isString } from './guards.js';
import { encodeAccountId, encodeCurrency, encodeHash, encodeUInt64 } from './primitives.js';

const MIN_IOU_EXPONENT = -96;
const MAX_IOU_EXPONENT = 80;
const MAX_IOU_PRECISION = 16;
const MIN_XRP = '1e-6';
const MAX_DROPS = '1e17';
const MAX_MPT = '9223372036854775807';

const NOT_XRP = 0x8000000000000000n;
const POSITIVE = 0x4000000000000000n;
const MPT_POSITIVE = 0x60;

type IssuedAmount = { currency: string; issuer: string; value: string };
type MptAmount = { mpt_issuance_id: string; value: string };

export const isIssuedAmount = (value: unknown): value is IssuedAmount =>
  isRecord(value) &&
  Object.keys(value).length === 3 &&
  isString(value.currency) &&
  isString(value.issuer) &&
  isString(value.value);

const isMptAmount = (value: unknown): value is MptAmount =>
  isRecord(value) && Object.keys(value).length === 2 && isString(value.mpt_issuance_id) && isString(value.value);

export const isAmount = (value: unknown): value is string | IssuedAmount | MptAmount =>
  isString(value) || isIssuedAmount(value) || isMptAmount(value);

/** Parses a whole number that is zero or between `min` and `max`. */
function parseInteger(value: string, min: string, max: string): bigint {
  const number = new BigNumber(value);
  const inRange = number.isZero() || (number.gte(min) && number.lte(max));
  if (value.includes('.') || !inRange) throw new Error(`${value} is an illegal amount`);
  return BigInt(value);
}

/** A sign bit, an 8-bit exponent and a 16-digit mantissa. */
function encodeIssuedValue(value: string): Uint8Array {
  const number = new BigNumber(value);
  if (number.isZero()) return encodeUInt64(NOT_XRP);
  if (number.e === null) throw new Error(`${value} is an illegal amount`);
  const exponent = number.e - (MAX_IOU_PRECISION - 1);
  if (number.precision() > MAX_IOU_PRECISION || exponent > MAX_IOU_EXPONENT || exponent < MIN_IOU_EXPONENT) {
    throw new Error('Decimal precision out of range');
  }
  const mantissa = BigInt(number.shiftedBy(-exponent).abs().toFixed());
  const sign = number.isPositive() ? POSITIVE : 0n;
  return encodeUInt64(NOT_XRP | sign | (BigInt(exponent + 97) << 54n) | mantissa);
}

export function encodeAmount(value: unknown): Uint8Array {
  if (isString(value)) return encodeUInt64(POSITIVE | parseInteger(value, MIN_XRP, MAX_DROPS));
  if (isIssuedAmount(value)) {
    return concatBytes(encodeIssuedValue(value.value), encodeCurrency(value.currency), encodeAccountId(value.issuer));
  }
  if (isMptAmount(value)) {
    return concatBytes(
      Uint8Array.of(MPT_POSITIVE),
      encodeUInt64(parseInteger(value.value, '0', MAX_MPT)),
      encodeHash(value.mpt_issuance_id, 24),
    );
  }
  throw new Error('Invalid type to construct an Amount');
}

/** Drops the zeros at the end of a token amount's fraction; an MPT amount with a fraction is refused otherwise. */
export function removeTrailingZeros(amount: unknown): unknown {
  if (!isIssuedAmount(amount) && !isMptAmount(amount)) return amount;
  const { value } = amount;
  return value.includes('.') && value.endsWith('0') ? { ...amount, value: new BigNumber(value).toFixed() } : amount;
}
