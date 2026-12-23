import { concatBytes } from '@noble/hashes/utils';
import { bytesToHex } from './bytes.js';
import { isFilledArray, isRecord, isString } from './guards.js';
import { encodeAccountId, encodeCurrency, encodeHash } from './primitives.js';

const PATH_SEPARATOR = /* @__PURE__ */ Uint8Array.of(0xff);
const PATH_SET_END = /* @__PURE__ */ Uint8Array.of(0x00);

const ACCOUNT = 0x01;
const CURRENCY = 0x10;
const ISSUER = 0x20;
const MPT = 0x40;

function encodeHop(hop: unknown): Uint8Array {
  if (!isRecord(hop)) throw new Error('Cannot construct PathSet from given value');
  const { account, currency, issuer, mpt_issuance_id: mptId } = hop;
  if (!account && !currency && !mptId && !issuer) {
    throw new Error('A path hop must contain at least one of account, currency, mpt_issuance_id, or issuer');
  }
  if (currency && mptId) throw new Error('Currency and mpt_issuance_id are mutually exclusive in a path hop');

  let type = 0;
  const parts: Uint8Array[] = [];
  const add = (flag: number, bytes: Uint8Array) => {
    type |= flag;
    parts.push(bytes);
  };
  if (account) add(ACCOUNT, encodeAccountId(account));
  if (isString(currency) && currency) add(CURRENCY, encodeCurrency(currency));
  const mpt = mptId ? encodeHash(mptId, 24) : undefined;
  if (mpt) add(MPT, mpt);
  if (issuer) {
    const issuerId = encodeAccountId(issuer);
    // An MPT id is a 4-byte sequence followed by its issuer.
    if (mpt && bytesToHex(mpt.slice(4)) !== bytesToHex(issuerId)) {
      throw new Error('A path hop issuer must match the issuer in its mpt_issuance_id');
    }
    add(ISSUER, issuerId);
  }
  return concatBytes(Uint8Array.of(type), ...parts);
}

/** Encodes the paths {@link validate} accepted. */
export function encodePathSet(paths: unknown): Uint8Array {
  if (!Array.isArray(paths) || !paths.every(isFilledArray)) {
    throw new Error('Cannot construct PathSet from given value');
  }
  const encoded = paths.map(path => concatBytes(...path.map(encodeHop)));
  return concatBytes(
    ...encoded.flatMap((path, index) => [path, index === encoded.length - 1 ? PATH_SET_END : PATH_SEPARATOR]),
  );
}
