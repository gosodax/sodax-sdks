# Bridge — `@sodax/dapp-kit`

Cross-chain token transfers via the hub-and-spoke vault architecture.

Pair: [`features/bridge.md`](../../../migration-v1-to-v2/knowledge/features/bridge.md).

## Hook surface

```ts
// @ai-snippets-skip
// Mutation
useBridge({ mutationOptions });
useBridgeApprove({ mutationOptions });
// bridge with the approval folded in: one EIP-5792 batch (one signature) when the wallet can
useBridgeWithApproval({ mutationOptions });

// Queries
// useBridgeAllowance nests payload + walletProvider under params (NOT at top level)
useBridgeAllowance({ params: { payload: CreateBridgeIntentParams<K>, walletProvider }, queryOptions });
// 'not-required' | 'atomic-batch' | 'sequential' — the path useBridgeWithApproval would take; not polled
useBridgeApprovalStrategy({ params: { payload, walletProvider, allowAccountUpgrade? }, queryOptions });
// Polls 3s from the source tx; stops on a terminal source, a rejected API key, or 40 consecutive
// ambiguous reads. A bridge with an MPC-relay end (misses tagged `context.mpcRelay`) gets 120, read at
// that chain's own pace when slower: every 30s on Bitcoin, so about an hour.
// Result-wrapped — narrow `data.value.source` ('backend' | 'relay' | 'mpcRelay';
// on 'mpcRelay' the hash is data.value.data.txs.hubMint.hash, or .txs.release.hash for a payout to Tron).
// Feed it `srcChainTxHash` (plus `dstChainKey`: a Tron source needs it, and with it a bridge between
// intent-relay chains answers through a hub RPC outage) on success, or `error.context.srcTxHash` /
// `srcChainKey` when the bridge
// failed after broadcast (verify / relay codes) — the deposit may still deliver.
useBridgeDetailedStatus({ params: { srcChainKey, srcTxHash, dstChainKey?, apiConfig? }, queryOptions });
useGetBridgeableAmount({ params: { from: XToken, to: XToken }, queryOptions });
useGetBridgeableTokens({ params: { from: SpokeChainKey, to: SpokeChainKey, token: string }, queryOptions });
```

For a bridge with an MPC-relay end, recover the original transfer before relying on status polling. Use the original deposit hash and destination, re-notify the source deposit if needed, and submit any missing hub delivery or release as described in the SDK bridge guide.

`use*Approve` is unchanged and still resolves to one transaction hash, but the SDK may send **two**
transactions on a token that rejects a non-zero to non-zero allowance change (Ethereum USDT today) —
the user signs twice and the hash is the **last** one's. An `isPending`-driven "Approving…" should say
so. See "Approve hooks can prompt the wallet twice" in [`architecture.md`](../architecture.md).

## Mutation params

```ts
// @ai-snippets-skip
type CreateBridgeIntentParams<K extends SpokeChainKey = SpokeChainKey> = {
  srcChainKey: K;
  srcAddress: string;
  srcToken: string;
  amount: bigint;
  dstChainKey: SpokeChainKey;
  dstToken: string;
  recipient: string;   // non-encoded recipient address on the destination chain
};

const { mutateAsyncSafe: bridge } = useBridge();
const result = await bridge({ params, walletProvider });
if (!result.ok) return;
const { srcChainTxHash, dstChainTxHash } = result.value;   // TxHashPair
```

## Query params

```ts
// @ai-snippets-skip
// useBridgeAllowance — payload + walletProvider nested under params
type UseBridgeAllowanceParams<K extends SpokeChainKey> = ReadHookParams<
  boolean,
  {
    payload: CreateBridgeIntentParams<K> | undefined;
    walletProvider: GetWalletProviderType<K> | undefined;
  }
>;

// useGetBridgeableAmount — flat: pair of XToken objects
type UseGetBridgeableAmountParams = ReadHookParams<BridgeLimit, {
  from: XToken | undefined;
  to: XToken | undefined;
}>;
// BridgeLimit = { amount: bigint; decimals: number; type: 'DEPOSIT_LIMIT' | 'WITHDRAWAL_LIMIT' }

// useGetBridgeableTokens — flat: (from, to, token)
type UseGetBridgeableTokensParams = ReadHookParams<XToken[], {
  from: SpokeChainKey | undefined;
  to: SpokeChainKey | undefined;
  token: string | undefined;
}>;
```

## Return shapes

| Hook | Returns |
|---|---|
| `useBridge` | `SafeUseMutationResult<TxHashPair, Error, ...>` (`{ srcChainTxHash, dstChainTxHash }`) |
| `useBridgeApprove` | `SafeUseMutationResult<TxReturnType<K, false>, Error, UseBridgeApproveVars<K>>` — chain-keyed receipt union (EVM/Stellar/Sui differ) |
| `useBridgeWithApproval` | `SafeUseMutationResult<BridgeWithApprovalResponse, Error, ...>` — `TxHashPair` plus `approvalStrategy`. A `TX_VERIFICATION_FAILED` with `context.reason === ATOMIC_BATCH_UNCONFIRMED` may still land: never bridge it again — mutate again with `resumeBatchId` / `resumeBatchCallCount` from its `context`, which sends nothing |
| `useBridgeApprovalStrategy` | `UseQueryResult<ApprovalStrategy, Error>` |
| `useBridgeAllowance` | `UseQueryResult<boolean, Error>` — already unwrapped; on SDK `!ok` the queryFn returns `false` (does NOT throw), so `isError` stays clean |
| `useGetBridgeableAmount` | `UseQueryResult<BridgeLimit, Error>` (richer than v1's bare `bigint`) |
| `useGetBridgeableTokens` | `UseQueryResult<XToken[], Error>` |

## Gotchas

1. **`useGetBridgeableAmount` takes XToken objects, not addresses + chain ids.** Each `XToken` carries its own `chainKey`. v1 took 4 separate args; v2 takes 2 objects.
2. **`useGetBridgeableAmount` value is `BridgeLimit`, not a bare bigint.** Access `result.value.amount` and `result.value.decimals` for the limit + scale.
3. **Tokens are bridgeable iff they share the same vault on the hub.** Use `useGetBridgeableTokens` to enumerate compatible destinations for a given source — passing an incompatible pair to `bridge()` rejects with `VALIDATION_FAILED`.
4. **`bridge()` returns `TxHashPair`, not a tuple.** Destructure as `{ srcChainTxHash, dstChainTxHash }` — never `[a, b]`.

## Cross-references

- [`../recipes/bridge.md`](../recipes/bridge.md) — full worked example.
- [`features/bridge.md`](../../../migration-v1-to-v2/knowledge/features/bridge.md) — v1 → v2 porting.
- `sodax-sdk`: `integration/knowledge/features/bridge.md` — underlying SDK bridge surface.
