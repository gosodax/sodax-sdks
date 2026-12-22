import { PublicKey, type PublicKeyLike } from './core/public-key.js';

export const TOKEN_PROGRAM_ID = /* @__PURE__ */ new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = /* @__PURE__ */ new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const ASSOCIATED_TOKEN_PROGRAM_ID = /* @__PURE__ */ new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

const ACCOUNT_SIZE = 165;
const MULTISIG_SIZE = 355;
const AMOUNT_OFFSET = 64;
const ACCOUNT_TYPE_TOKEN_ACCOUNT = 2;

/** Derives the associated token account of `owner`, which may itself be a program-derived address. */
export function getAssociatedTokenAddress(
  mint: PublicKeyLike,
  owner: PublicKeyLike,
  programId: PublicKeyLike = TOKEN_PROGRAM_ID,
): PublicKey {
  const seeds = [owner.toBytes(), programId.toBytes(), mint.toBytes()];
  return PublicKey.findProgramAddressSync(seeds, ASSOCIATED_TOKEN_PROGRAM_ID)[0];
}

/** Reads a token account's balance; throws unless the account is a token account of `programId`. */
export function unpackTokenAmount(
  account: { data: Uint8Array; owner: PublicKeyLike },
  programId: PublicKeyLike,
): bigint {
  const { data, owner } = account;
  if (owner.toBase58() !== programId.toBase58()) throw new Error('Account is owned by another program');
  if (data.length < ACCOUNT_SIZE || data.length === MULTISIG_SIZE) throw new Error('Invalid token account size');
  if (data.length > ACCOUNT_SIZE && data[ACCOUNT_SIZE] !== ACCOUNT_TYPE_TOKEN_ACCOUNT) {
    throw new Error('Not a token account');
  }
  return new DataView(data.buffer, data.byteOffset).getBigUint64(AMOUNT_OFFSET, true);
}
