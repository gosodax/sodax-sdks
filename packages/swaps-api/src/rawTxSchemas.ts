// Per-chain schemas for the unsigned `tx`, picked by source chain key because several are identical on the wire.
// `packages/bridge-api/src/rawTxSchemas.ts` is a copy; nothing keeps the two in step.

import { getChainType } from '@sodax/types';
import type { Address, ContractArgs, Hex, RawTxReturnType, SpokeChainKey } from '@sodax/types';
import * as v from 'valibot';

// Validated as strings, typed as their branded types.
const AddressSchema = v.custom<Address>(input => typeof input === 'string');
const HexSchema = v.custom<Hex>(input => typeof input === 'string');

/**
 * Non-negative decimal string → `bigint`. The regex rejects what `BigInt()` would silently accept, such as `''` → `0n`
 * and `'0x1f'` → `31n`.
 */
const BigintFromString = v.pipe(v.string(), v.regex(/^\d+$/), v.toBigint());

/**
 * Wire `{ "0": N, "1": N, … }` → `Uint8Array`; integer-like keys enumerate in ascending order. Entries are checked as
 * bytes because `Uint8Array.from` would silently wrap them.
 */
const BytesFromIndexRecord = v.pipe(
  v.record(v.string(), v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(255))),
  v.transform(indexed => Uint8Array.from(Object.values(indexed))),
);

export const EvmRawTxSchema = v.object({
  from: AddressSchema,
  to: AddressSchema,
  value: BigintFromString,
  data: HexSchema,
});

const SolanaRawTxSchema = v.object({
  from: v.string(),
  to: v.string(),
  value: BigintFromString,
  data: v.string(),
});

const SuiRawTxSchema = v.object({
  from: HexSchema,
  to: v.string(),
  value: BigintFromString,
  data: v.string(),
});

const StellarRawTxSchema = v.object({
  from: v.string(),
  to: v.string(),
  value: BigintFromString,
  data: v.string(),
});

/** A deposit to the MPC relay: `to` is the reserve, `data` the OP_RETURN memo, `psbt` the unsigned payment (Base64). */
const BitcoinRawTxSchema = v.object({
  from: v.string(),
  to: v.string(),
  value: BigintFromString,
  data: v.string(),
  token: v.string(),
  psbt: v.string(),
});

export const InjectiveRawTxSchema = v.object({
  from: HexSchema,
  to: HexSchema,
  signedDoc: v.object({
    bodyBytes: BytesFromIndexRecord,
    authInfoBytes: BytesFromIndexRecord,
    chainId: v.string(),
    accountNumber: BigintFromString,
  }),
});

/** `args` is an opaque union. */
const NearRawTxSchema = v.object({
  signerId: v.string(),
  params: v.object({
    contractId: v.string(),
    method: v.string(),
    args: v.custom<ContractArgs>(input => typeof input === 'object' && input !== null),
    gas: v.optional(BigintFromString),
    deposit: v.optional(BigintFromString),
  }),
});

const StacksRawTxSchema = v.object({
  payload: v.string(),
  estimatedLength: v.optional(v.number()),
});

/**
 * `raw_data` keeps any extra fields: a browser wallet signs from it and checks it against `raw_data_hex`. That `txID`
 * hashes that hex is the signer's check, not this parse.
 */
const TronRawTxSchema = v.object({
  txID: v.pipe(v.string(), v.regex(/^[0-9a-fA-F]{64}$/)),
  raw_data_hex: v.pipe(v.string(), v.regex(/^(?:[0-9a-fA-F]{2})+$/)),
  raw_data: v.looseObject({
    contract: v.array(v.unknown()),
    expiration: v.pipe(v.number(), v.integer(), v.minValue(0)),
    ref_block_bytes: v.optional(v.string()),
    ref_block_hash: v.optional(v.string()),
    timestamp: v.optional(v.number()),
    fee_limit: v.optional(v.number()),
    data: v.optional(v.string()),
  }),
  visible: v.optional(v.boolean()),
});

/** Permissive fallback for an unmapped chain key. */
const AnyRawTxSchema = v.custom<RawTxReturnType>(input => typeof input === 'object' && input !== null);

/** Never throws: an unmapped key gets the permissive schema. */
export function rawTxSchemaForChainKey(chainKey: string): v.GenericSchema<unknown, RawTxReturnType> {
  let chainType: string | undefined;
  try {
    chainType = getChainType(chainKey as SpokeChainKey);
  } catch {
    chainType = undefined;
  }
  switch (chainType) {
    case 'EVM':
      return EvmRawTxSchema;
    case 'SOLANA':
      return SolanaRawTxSchema;
    case 'SUI':
      return SuiRawTxSchema;
    case 'STELLAR':
      return StellarRawTxSchema;
    case 'INJECTIVE':
      return InjectiveRawTxSchema;
    case 'STACKS':
      return StacksRawTxSchema;
    case 'NEAR':
      return NearRawTxSchema;
    case 'TRON':
      return TronRawTxSchema;
    case 'BITCOIN':
      return BitcoinRawTxSchema;
    default:
      return AnyRawTxSchema;
  }
}
