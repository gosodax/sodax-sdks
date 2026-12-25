import type {
  BridgeAllowanceCheckResponseV2,
  BridgeApproveResponseV2,
  BridgeSubmitTxResponseV2,
  BridgeSubmitTxStatusResponseV2,
  BridgeTokenV2,
  BridgeableAmountResponseV2,
  BridgeableCheckResponseV2,
  BridgeFeeResponseV2,
  CreateBridgeIntentResponseV2,
  GetBridgeTokensByChainResponseV2,
  GetBridgeTokensResponseV2,
  PacketDataV2,
  RawTxReturnType,
  RelayExtraDataResponseV2,
} from '@sodax/types';
import * as v from 'valibot';

// Response schemas mirroring `backendBridgeApiV2.ts`; unknown fields are ignored. Unlike swaps, there is no `intent` or
// `intent_hash`: the bridge is vault-backed, with no solver.

const RelayExtraDataResponseSchema = v.object({
  address: v.string(),
  payload: v.string(),
});

const BridgeTokenSchema = v.object({
  symbol: v.string(),
  name: v.string(),
  decimals: v.number(),
  address: v.string(),
  chainKey: v.string(),
  hubAsset: v.string(),
  vault: v.string(),
});

export const BridgeTokensResponseSchema = v.record(v.string(), v.array(BridgeTokenSchema));

export const BridgeTokensByChainResponseSchema = v.array(BridgeTokenSchema);

export const BridgeAllowanceCheckResponseSchema = v.object({
  valid: v.boolean(),
});

/** `resetTx` rides the same schema; see `BridgeApproveResponseV2` for when it appears. */
export const makeBridgeApproveResponseSchema = (txSchema: v.GenericSchema<unknown, RawTxReturnType>) =>
  v.object({ tx: txSchema, resetTx: v.optional(txSchema) });

export const makeCreateBridgeIntentResponseSchema = (txSchema: v.GenericSchema<unknown, RawTxReturnType>) =>
  v.object({
    tx: txSchema,
    relayData: RelayExtraDataResponseSchema,
  });

export const BridgeSubmitTxResponseSchema = v.object({
  success: v.boolean(),
  data: v.object({
    status: v.picklist(['inserted', 'duplicate']),
    message: v.string(),
  }),
});

/** Snake_case, as stored. */
const BridgePacketDataSchema = v.object({
  src_chain_id: v.number(),
  src_tx_hash: v.string(),
  src_address: v.string(),
  status: v.picklist(['pending', 'validating', 'executing', 'executed']),
  dst_chain_id: v.number(),
  conn_sn: v.number(),
  dst_address: v.string(),
  dst_tx_hash: v.string(),
  signatures: v.array(v.string()),
  payload: v.string(),
});

/** Present once executed. */
const BridgeSubmitTxStatusResultSchema = v.object({
  dstIntentTxHash: v.string(),
  packetData: v.optional(BridgePacketDataSchema),
});

/** `status` and `failedAtStep` are plain strings so a new backend state never breaks parsing. */
const BridgeSubmitTxStatusDataSchema = v.object({
  txHash: v.string(),
  srcChainKey: v.string(),
  dstChainKey: v.optional(v.string()),
  status: v.string(),
  failedAtStep: v.optional(v.string()),
  failureReason: v.optional(v.string()),
  hubTxHash: v.optional(v.string()),
  processingAttempts: v.number(),
  abandonedAt: v.optional(v.string()),
  result: v.optional(BridgeSubmitTxStatusResultSchema),
  userMessage: v.optional(v.string()),
});

/** GET /bridge/submit-tx/status (`BridgeSubmitTxStatusResponseV2`). */
export const BridgeSubmitTxStatusResponseSchema = v.object({
  success: v.boolean(),
  data: BridgeSubmitTxStatusDataSchema,
});

export const BridgeFeeResponseSchema = v.object({ fee: v.string() });

/** `amount` is a decimal string. */
const BridgeLimitSchema = v.object({
  amount: v.string(),
  decimals: v.number(),
  type: v.picklist(['DEPOSIT_LIMIT', 'WITHDRAWAL_LIMIT']),
});

export const BridgeableAmountResponseSchema = v.object({ limit: BridgeLimitSchema });

export const BridgeableCheckResponseSchema = v.object({ bridgeable: v.boolean() });

// Each entry fails `tsc` if a schema stops matching its contract type. `Extends` is one-way, for `readonly` responses
// only; the rest use the strict `Equal`, which also catches a removed field.

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Extends<A, B> = [A] extends [B] ? true : false;
type Expect<T extends true> = T;

/** @public Exported only because `tsc` reports an unused type otherwise (TS6196). */
export type SchemaDriftGuards = [
  Expect<Equal<v.InferOutput<typeof BridgeTokenSchema>, BridgeTokenV2>>,
  Expect<Equal<v.InferOutput<typeof RelayExtraDataResponseSchema>, RelayExtraDataResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgePacketDataSchema>, PacketDataV2>>,
  Expect<Extends<v.InferOutput<typeof BridgeTokensResponseSchema>, GetBridgeTokensResponseV2>>,
  Expect<Extends<v.InferOutput<typeof BridgeTokensByChainResponseSchema>, GetBridgeTokensByChainResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeAllowanceCheckResponseSchema>, BridgeAllowanceCheckResponseV2>>,
  Expect<Equal<v.InferOutput<ReturnType<typeof makeBridgeApproveResponseSchema>>, BridgeApproveResponseV2>>,
  Expect<Equal<v.InferOutput<ReturnType<typeof makeCreateBridgeIntentResponseSchema>>, CreateBridgeIntentResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeSubmitTxResponseSchema>, BridgeSubmitTxResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeSubmitTxStatusResponseSchema>, BridgeSubmitTxStatusResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeFeeResponseSchema>, BridgeFeeResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeableAmountResponseSchema>, BridgeableAmountResponseV2>>,
  Expect<Equal<v.InferOutput<typeof BridgeableCheckResponseSchema>, BridgeableCheckResponseV2>>,
];
