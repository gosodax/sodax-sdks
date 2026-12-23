import { concatBytes } from '@noble/hashes/utils';
import { decodeXAddress, encodeAddress } from './address.js';
import { encodeAmount } from './amount.js';
import { isRecord, isString } from './guards.js';
import { encodePathSet } from './path-set.js';
import { encodeAccountId, encodeBlob, encodeHash, encodeUInt32 } from './primitives.js';

type Encode = (value: unknown) => Uint8Array;
type Field = { type: number; id: number; encode: Encode; hasLength?: boolean; isSigned?: false };

const TRANSACTION_TYPES = { Payment: 0, TrustSet: 20 };

export const isTransactionType = (value: unknown): value is keyof typeof TRANSACTION_TYPES =>
  isString(value) && Object.hasOwn(TRANSACTION_TYPES, value);

const OBJECT_END = Uint8Array.of(0xe1);
const ARRAY_END = Uint8Array.of(0xf1);

const uint32 = (id: number): Field => ({ type: 2, id, encode: encodeUInt32 });
const hash256 = (id: number): Field => ({ type: 5, id, encode: value => encodeHash(value, 32) });
const amount = (id: number): Field => ({ type: 6, id, encode: encodeAmount });
const blob = (id: number): Field => ({ type: 7, id, encode: encodeBlob, hasLength: true });
const account = (id: number): Field => ({ type: 8, id, encode: encodeAccountId, hasLength: true });

/** The fields the ledger accepts on a Payment or a TrustSet, with the numbers its binary format gives them. */
export const FIELDS: ReadonlyMap<string, Field> = new Map<string, Field>([
  ['TransactionType', { type: 1, id: 2, encode: encodeTransactionType }],
  ['NetworkID', uint32(1)],
  ['Flags', uint32(2)],
  ['SourceTag', uint32(3)],
  ['Sequence', uint32(4)],
  ['DestinationTag', uint32(14)],
  ['QualityIn', uint32(20)],
  ['QualityOut', uint32(21)],
  ['LastLedgerSequence', uint32(27)],
  ['OperationLimit', uint32(29)],
  ['TicketSequence', uint32(41)],
  ['PreviousTxnID', hash256(5)],
  ['AccountTxnID', hash256(9)],
  ['InvoiceID', hash256(17)],
  ['DomainID', hash256(34)],
  ['Amount', amount(1)],
  ['LimitAmount', amount(3)],
  ['Fee', amount(8)],
  ['SendMax', amount(9)],
  ['DeliverMin', amount(10)],
  ['SigningPubKey', blob(3)],
  ['TxnSignature', { ...blob(4), isSigned: false }],
  ['MemoType', blob(12)],
  ['MemoData', blob(13)],
  ['MemoFormat', blob(14)],
  ['Account', account(1)],
  ['Destination', account(3)],
  ['Delegate', account(12)],
  ['Memo', { type: 14, id: 10, encode: value => concatBytes(encodeFields(value), OBJECT_END) }],
  ['Memos', { type: 15, id: 9, encode: encodeMemos }],
  ['Paths', { type: 18, id: 1, encode: encodePathSet }],
  ['CredentialIDs', { type: 19, id: 5, encode: encodeHashes, hasLength: true }],
]);

function encodeTransactionType(value: unknown): Uint8Array {
  if (!isTransactionType(value)) throw new Error('Cannot construct TransactionType from given value');
  return Uint8Array.of(0, TRANSACTION_TYPES[value]);
}

function encodeMemos(memos: unknown): Uint8Array {
  if (!Array.isArray(memos) || !memos.every(memo => isRecord(memo) && Object.keys(memo).length === 1)) {
    throw new Error('Cannot construct STArray from value given');
  }
  return concatBytes(...memos.map(memo => encodeFields(memo)), ARRAY_END);
}

function encodeHashes(hashes: unknown): Uint8Array {
  if (!Array.isArray(hashes)) throw new Error('Cannot construct Vector256 from given value');
  return concatBytes(...hashes.map(hash => encodeHash(hash, 32)));
}

function encodeHeader({ type, id }: Field): Uint8Array {
  if (type < 16) return id < 16 ? Uint8Array.of((type << 4) | id) : Uint8Array.of(type << 4, id);
  return id < 16 ? Uint8Array.of(id, type) : Uint8Array.of(0, type, id);
}

function encodeLength(length: number): Uint8Array {
  if (length <= 192) return Uint8Array.of(length);
  if (length <= 12480) {
    const rest = length - 193;
    return Uint8Array.of(193 + (rest >>> 8), rest & 0xff);
  }
  if (length <= 918744) {
    const rest = length - 12481;
    return Uint8Array.of(241 + (rest >>> 16), (rest >>> 8) & 0xff, rest & 0xff);
  }
  throw new Error('Overflow error');
}

/** Finds a field. Lower-case names, such as the `hash` a node adds, are not ledger fields and are skipped. */
function findField(name: string): Field | undefined {
  const field = FIELDS.get(name);
  if (!field && name.charAt(0) !== name.charAt(0).toLowerCase()) {
    throw new Error(`Field ${name} is not defined in the definitions`);
  }
  return field;
}

function encodeFields(object: unknown, forSigning = false): Uint8Array {
  if (!isRecord(object)) throw new Error('Cannot construct STObject from value given');
  const parts = Object.entries(object)
    .flatMap(([name, value]) => {
      const field = findField(name);
      return field && value !== undefined && !(forSigning && field.isSigned === false) ? [{ field, value }] : [];
    })
    .sort((a, b) => a.field.type - b.field.type || a.field.id - b.field.id)
    .flatMap(({ field, value }) => {
      const bytes = field.encode(value);
      return [encodeHeader(field), ...(field.hasLength ? [encodeLength(bytes.length)] : []), bytes];
    });
  return concatBytes(...parts);
}

/** Moves the tag of an X-address into the tag field that goes with it. */
function splitXAddress(tx: Record<string, unknown>, name: string, tagName: string): Record<string, unknown> {
  const value = tx[name];
  const decoded = isString(value) ? decodeXAddress(value) : undefined;
  if (decoded?.tag === undefined) return tx;
  if (tx[tagName] !== undefined) throw new Error(`Cannot have ${name} X-Address and ${tagName}`);
  return { ...tx, [name]: encodeAddress(decoded.accountId), [tagName]: decoded.tag };
}

/** Encodes a transaction in the ledger's binary format, without its signature when `forSigning`. */
export function serializeTransaction(tx: Record<string, unknown>, options: { forSigning: boolean }): Uint8Array {
  const withSourceTag = splitXAddress(tx, 'Account', 'SourceTag');
  return encodeFields(splitXAddress(withSourceTag, 'Destination', 'DestinationTag'), options.forSigning);
}
