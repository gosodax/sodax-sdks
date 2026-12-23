import { concatBytes } from '@noble/hashes/utils';
import { decodeXAddress, encodeAddress } from './address.js';
import { encodeAmount } from './amount.js';
import { isRecord, isString } from './guards.js';
import { encodePathSet } from './path-set.js';
import { encodeAccountId, encodeBlob, encodeHash, encodeUInt32 } from './primitives.js';

const TRANSACTION_TYPES = { Payment: 0, TrustSet: 20 };

export const isTransactionType = (value: unknown): value is keyof typeof TRANSACTION_TYPES =>
  isString(value) && Object.hasOwn(TRANSACTION_TYPES, value);

const OBJECT_END = /* @__PURE__ */ Uint8Array.of(0xe1);
const ARRAY_END = /* @__PURE__ */ Uint8Array.of(0xf1);

/** The fields the ledger accepts on a Payment or a TrustSet, as the type and number its binary format gives them. */
const FIELDS = {
  TransactionType: { type: 1, id: 2 },
  NetworkID: { type: 2, id: 1 },
  Flags: { type: 2, id: 2 },
  SourceTag: { type: 2, id: 3 },
  Sequence: { type: 2, id: 4 },
  DestinationTag: { type: 2, id: 14 },
  QualityIn: { type: 2, id: 20 },
  QualityOut: { type: 2, id: 21 },
  LastLedgerSequence: { type: 2, id: 27 },
  OperationLimit: { type: 2, id: 29 },
  TicketSequence: { type: 2, id: 41 },
  PreviousTxnID: { type: 5, id: 5 },
  AccountTxnID: { type: 5, id: 9 },
  InvoiceID: { type: 5, id: 17 },
  DomainID: { type: 5, id: 34 },
  Amount: { type: 6, id: 1 },
  LimitAmount: { type: 6, id: 3 },
  Fee: { type: 6, id: 8 },
  SendMax: { type: 6, id: 9 },
  DeliverMin: { type: 6, id: 10 },
  SigningPubKey: { type: 7, id: 3 },
  TxnSignature: { type: 7, id: 4 },
  MemoType: { type: 7, id: 12 },
  MemoData: { type: 7, id: 13 },
  MemoFormat: { type: 7, id: 14 },
  Account: { type: 8, id: 1 },
  Destination: { type: 8, id: 3 },
  Delegate: { type: 8, id: 12 },
  Memo: { type: 14, id: 10 },
  Memos: { type: 15, id: 9 },
  Paths: { type: 18, id: 1 },
  CredentialIDs: { type: 19, id: 5 },
} as const;

type Field = (typeof FIELDS)[keyof typeof FIELDS];
type TypeEncoder = { encode: (value: unknown) => Uint8Array; hasLength?: boolean };

const ENCODERS: Record<Field['type'], TypeEncoder> = {
  1: { encode: encodeTransactionType },
  2: { encode: encodeUInt32 },
  5: { encode: value => encodeHash(value, 32) },
  6: { encode: encodeAmount },
  7: { encode: encodeBlob, hasLength: true },
  8: { encode: encodeAccountId, hasLength: true },
  14: { encode: value => concatBytes(encodeFields(value), OBJECT_END) },
  15: { encode: encodeMemos },
  18: { encode: encodePathSet },
  19: { encode: encodeHashes, hasLength: true },
};

const isFieldName = (name: string): name is keyof typeof FIELDS => Object.hasOwn(FIELDS, name);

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
  if (isFieldName(name)) return FIELDS[name];
  if (name.charAt(0) === name.charAt(0).toLowerCase()) return undefined;
  throw new Error(`Field ${name} is not defined in the definitions`);
}

function encodeFields(object: unknown, forSigning = false): Uint8Array {
  if (!isRecord(object)) throw new Error('Cannot construct STObject from value given');
  const parts = Object.entries(object)
    .flatMap(([name, value]) => {
      const field = findField(name);
      const isLeftOut = value === undefined || (forSigning && name === 'TxnSignature');
      return field && !isLeftOut ? [{ field, value }] : [];
    })
    .sort((a, b) => a.field.type - b.field.type || a.field.id - b.field.id)
    .flatMap(({ field, value }) => {
      const { encode, hasLength } = ENCODERS[field.type];
      const bytes = encode(value);
      return [encodeHeader(field), ...(hasLength ? [encodeLength(bytes.length)] : []), bytes];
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
