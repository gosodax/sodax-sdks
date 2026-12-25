---
name: sodax-sdk-bridge
description: 'Granular skill for the @sodax/sdk v2 bridge feature only — cross-chain token transfer via vault. Use when the task is specifically bridging (e.g. "bridge tokens cross-chain with Sodax", "Sodax bridge", "transfer USDC from Arbitrum to Stellar via Sodax", "check bridgeable amount"). The bridge() method returns `TxHashPair = { srcChainTxHash, dstChainTxHash }` for every cross-chain mutation. Covers BOTH integration (new v2 code) and migration (port v1 BridgeService). Skill links into the parent sodax-sdk knowledge tree. For React dapps, prefer sodax-dapp-kit.'
license: MIT
metadata:
  version: '0.0.1'
  author: sodax
---

# Bridge (Core SDK granular skill)

Granular skill for `BridgeService` — `sodax.bridge`. Feature tag: `'bridge'`.

## Step 1 — Clarify with user before coding

1. **New code or v1 → v2 port?**
2. **Signed flow (frontend) or unsigned-tx (backend)?**
3. **Need a bridgeable-amount precheck?** Use `getBridgeableAmount` to read the vault cap before submitting. If `error.code === 'VALIDATION_FAILED'` and `error.context?.field === 'route'`, no vault step runs, so no vault limit applies.
4. **One signature?** `bridgeWithApproval` folds the approval in (one EIP-5792 batch when the wallet can); `getApprovalStrategy` labels the button first. Plain `bridge()` expects the allowance to be set already; without `bridgeWithApproval`, set it with `isAllowanceValid()` + `approve()` first.
5. **Source / destination chains** — confirm both are supported spoke chains, and the destination address format matches the chain (vd Stellar address starts with `G`, Solana base58, Bitcoin specific encodings).

## Integration workflow

1. [`../integration/knowledge/ai-rules.md`](../integration/knowledge/ai-rules.md).
2. [`../integration/knowledge/features/bridge.md`](../integration/knowledge/features/bridge.md) — API surface, `TxHashPair` return shape, bridgeable-amount reads.
3. Path-specific recipe:
   - Signed → [`../integration/knowledge/recipes/signed-tx-flow.md`](../integration/knowledge/recipes/signed-tx-flow.md)
   - Unsigned → [`../integration/knowledge/recipes/raw-tx-flow.md`](../integration/knowledge/recipes/raw-tx-flow.md)
4. **From or to Bitcoin** → [`../integration/knowledge/recipes/bitcoin-mpc.md`](../integration/knowledge/recipes/bitcoin-mpc.md). Other chain quirks (Stellar trustline, Solana PDA, Tron MPC relay) → [`../integration/knowledge/chain-specifics.md`](../integration/knowledge/chain-specifics.md).
5. Errors (`feature: 'bridge'`) → [`../integration/knowledge/reference/error-codes.md`](../integration/knowledge/reference/error-codes.md).

### Bridge-specific anti-patterns

- **Destructuring the return as an array or single hash.** `bridge()` returns `{ srcChainTxHash, dstChainTxHash }` — destructure by name.
- **Skipping the bridgeable-amount check.** Submitting an amount over the vault cap fails at intent creation (`INTENT_CREATION_FAILED`) when the hub simulation runs. With `skipSimulation: true`, from any MPC-relay chain but `BITCOIN_MPC_MAINNET`, or in USER mode on the deprecated `BITCOIN_MAINNET`, no simulation runs: the deposit lands and the hub execution fails afterwards, so check first.
- **Repeating a bridge after a post-broadcast failure.** Keep `error.context.srcTxHash`. For an intent-relay bridge, poll `getDetailedStatus`; if the relay submission failed, resubmit the same deposit to the intent relay with its original data. For a bridge with an MPC-relay end, follow [same-hash bridge recovery](../integration/knowledge/features/bridge.md) to drive any missing deposit or hub leg before polling. Do not call `bridge()` again.

## Migration workflow (v1 → v2)

1. [`../migration-v1-to-v2/knowledge/ai-rules.md`](../migration-v1-to-v2/knowledge/ai-rules.md).
2. [`../migration-v1-to-v2/knowledge/features/bridge.md`](../migration-v1-to-v2/knowledge/features/bridge.md) — v1 `bridge()` returned a string; v2 returns `TxHashPair`. Update all destructuring sites.
3. v1 `BridgeError` → v2 `SodaxError<C>` with `feature: 'bridge'`.

## Verification

1. `pnpm tsc --noEmit` clean.
2. Every `await sodax.bridge.<method>(...)` has `if (!result.ok)`.
3. No string-typed return destructuring at `bridge()` call sites.

## Related granular skills (same family)

- [`../swap/SKILL.md`](../swap/SKILL.md) — for intent-based cross-chain swaps (different from a direct bridge: swap goes via a solver).
- [`../recovery/SKILL.md`](../recovery/SKILL.md) — `RecoveryService` for stuck assets on the hub.

For multi-feature tasks, load the broad [`sodax-sdk` skill](../SKILL.md).

When either end uses the MPC relay, settle with `sodax.spoke.settle` using the original transaction, `relayData`, inbound direction and the original destination.
