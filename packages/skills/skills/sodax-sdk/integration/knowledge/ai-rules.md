# AI rules — `@sodax/sdk` integration

DO / DO NOT / workflow / stop conditions for AI agents writing `@sodax/sdk` v2 code. Read this **before** the per-feature docs — these rules are how you avoid the load-bearing v2 traps.

## Workflow (do these in order)

1. **Survey the project before touching code.**

   ```bash
   pnpm tsc --noEmit           # baseline typecheck
   grep -rE '@sodax/(sdk|types)' --include='*.ts' --include='*.tsx' src/   # see what's already imported
   ```

2. **Tokens come from the installed SDK version.** `initialize()` fetches nothing, so `sodax.config` and the feature services know only the tokens bundled with that `@sodax/sdk` release and reject newer ones. For those, use the `sodax.api.*` clients; see [`recipes/initialize-sodax.md`](recipes/initialize-sodax.md) § "Where supported tokens come from".
3. **Pick `raw: true` vs `raw: false` explicitly.** Reads and unsigned-tx-building flows take `raw: true` and don't need a wallet. Signed flows take `raw: false` + a chain-narrowed `walletProvider`. Leaving `raw` out means `raw: false`, so the type system then requires the `walletProvider`. See [`architecture.md`](architecture.md) § 6.
4. **Branch on `result.ok` before reading `.value` or `.error`.** Every async public method returns `Promise<Result<T, SodaxError>>`. `try/catch` does **not** catch SDK-level failures — see DO NOT § below.
5. **Discriminate errors by `(error.feature, error.code)`.** Use `isSodaxError(e)` first, then switch on the pair. Don't string-match `error.message`.

## DO

- **DO** confirm an API resolves against the installed `@sodax/sdk` before building on it: these skills track `main`, which can be ahead of your release. If your SDK has no `*WithApproval` helper, use the allowance check, `approve`, then the plain call (`swap` / `bridge` / `vaultSwap`; a vault deposit approves its spoke input token with `sodax.swaps.isAllowanceValid` / `approve`).

- **DO** branch on `result.ok` for every SDK call. Forward sub-`Result`s without re-wrapping (`if (!sub.ok) return sub`).
- **DO** use `isSodaxError(e)` over bare `instanceof SodaxError`. Bundle-safe in cross-realm code (mixed ESM/CJS, monorepos with multiple package copies).
- **DO** discriminate errors via `(error.feature, error.code)`. The narrow per-method code unions (e.g. `CreateSupplyIntentErrorCode`) enable exhaustive `switch`.
- **DO** use `ChainKeys.X` constants for chain identifiers. Never hard-code chain-key string values like `'ethereum'` or `'0xa4b1.arbitrum'`.
- **DO** use `declare const xxxWallet: I*WalletProvider` placeholders in code examples or generated docs. Implementations are not part of `@sodax/sdk`; substitute the consumer's own wallet object at the call site.
- **DO** hand `new Sodax` the chain types and features the app uses: `new Sodax({ chains: { evm }, features: { swaps } })`. Both options are required. Take both records from `@sodax/sdk/all` only when the app uses everything. See [`recipes/initialize-sodax.md`](recipes/initialize-sodax.md).
- **DO** import core and every type from `@sodax/sdk`, and each chain type and feature, with its run-time names such as `SwapService` or `summarizeSwapStatus`, from its path: `@sodax/sdk/chains/<chain type>` or `@sodax/sdk/features/<feature>`. Types from `@sodax/types` are re-exported by `@sodax/sdk`.
- **DO** preserve literal chain keys in generic positions where possible (e.g. `srcChainKey: ChainKeys.ETHEREUM_MAINNET as const`) — TypeScript narrowing flows from the literal, including the `walletProvider` parameter type.
- **DO** use `ChainKeys.BITCOIN_MPC_MAINNET` for anything Bitcoin, and start from [`recipes/bitcoin.md`](recipes/bitcoin.md), or [`recipes/bitcoin-swaps-api.md`](recipes/bitcoin-swaps-api.md) on a server or in a script with an API key. **DO NOT** use `BITCOIN_MAINNET` (Bound Exchange, Radfi) in new code: it is deprecated.

## DO NOT

- **DO NOT** wrap `await sodax.<method>(...)` in `try/catch` and expect SDK-level failures (`RELAY_TIMEOUT`, `EXECUTION_FAILED`, etc.) to land there. They don't — the SDK resolves `{ ok: false, error }` instead of throwing. `catch` only fires for synchronous wrapper exceptions.
- **DO NOT** import from `@sodax/sdk/dist/...`. Deep imports are unstable across releases; only `@sodax/sdk`, `@sodax/sdk/chains/<chain type>`, `@sodax/sdk/features/<feature>` and `@sodax/sdk/all` are the public contract.
- **DO NOT** add `@sodax/types` as a separate dependency. It's bundled / re-exported via `@sodax/sdk`. Adding it independently invites version skew.
- **DO NOT** destructure cross-chain mutation results as arrays — `[a, b] = result.value` is wrong. The shape is `TxHashPair = { srcChainTxHash, dstChainTxHash }` (object), or from Tron `{ trackingId, dstChainTxHash }` for `moneyMarket.{borrow,withdraw}` and `dex.assetService.withdraw` (`OutboundSettlement<K>`). This applies to `bridge.bridge`, `staking.{stake,unstake,instantUnstake,claim,cancelUnstake}`, `dex.assetService.{deposit,withdraw}`, `dex.clService.{supplyLiquidity,increaseLiquidity,decreaseLiquidity,claimRewards}`, `moneyMarket.{supply,borrow,withdraw,repay}`, `migration.migratebnUSD` — all of them.
- **DO NOT** look for MM reserve/position reads on `sodax.backendApi`. `getReservesData`, `getUserReservesData`, `getATokensBalances`, `getReservesHumanized`, etc. live on the `sodax.moneyMarket.data` sub-service (`MoneyMarketDataService`), and they throw on failure (bare `Promise<T>`, not a `Result`) — wrap them in try/catch.
- **DO NOT** reach for an `intentRelayApi` property on the `Sodax` instance — there is no such property. The relay layer is exposed as two top-level functions, `relayTxAndWaitPacket` and `submitTransaction` (re-exported from `@sodax/sdk`). Call them directly if you need custom relay orchestration; with Tron on either leg, call `sodax.spoke.settle` instead.
- **DO NOT** call `getStakeRatio` and treat its return as `Result<bigint>`. It's `Result<[xSodaAmount, previewDepositAmount]>` — a tuple of two bigints.
- **DO NOT** call methods that need a wallet provider with `raw: true` — TypeScript rejects `walletProvider` when `raw: true`. Use `raw: false` + `walletProvider`, or stick to read methods.
- **DO NOT** send a zero or hand-picked minimum output (`minOutputAmount: 0n` or a literal). Derive it from a live quote for that exact input minus a slippage tolerance in basis points, show both to the user before they sign, and disable the action while there is no quote. The SDK does not reject a zero minimum (swaps and bridge only enforce the 546-sat dust floor on a BTC payout); a zero minimum accepts any fill.
- **DO NOT** add a `partnerFee` the integrator did not ask for. It is optional; omit it by default, and never copy a fee receiver address from a SODAX demo, doc, or example.
- **DO NOT** pass `skipSimulation: true` in user-facing flows. The simulation replays the hub-side execution and catches an intent that would revert there before the user signs it.

## Stop conditions (defer to user)

| Signal | Why stop |
|---|---|
| User wants a chain not in `ChainKeys.*` | Adding a new chain requires SDK-level changes to `@sodax/types`/`@sodax/sdk` — out of scope for consumer code. |
| User expects `await sodax.config.initialize()` to load new tokens | Explain that it fetches nothing today; tokens come from the installed SDK. Offer an SDK upgrade or the `sodax.api.*` path. |
| User code expects sibling-package imports (e.g. `@sodax/wallet-sdk-core` instances) | Out of scope here — consumer owns the wallet-provider implementation. Document the `I*WalletProvider` shape they need to satisfy or instruct them to install `@sodax/wallet-sdk-core` separately and refer to that package's docs. |
| User wants browser-extension wallet wiring inside SDK code | Not the SDK's concern. Consumer owns the wallet layer. |

## Verification protocol

Before declaring an SDK integration "done":

```bash
# 1. Type-check the consumer.
pnpm -C <consumer> tsc --noEmit

# 2. Confirm no leftover v1 patterns (if porting).
grep -rE '_MAINNET_CHAIN_ID\b|\bxChainId\b|\bSpokeChainId\b|\bSpokeProvider\b' src/

# 3. Confirm Result branching is in place.
grep -rE 'await sodax\.\w+\.\w+\([^)]*\)' src/ | grep -v '\.ok\|\.value\|\.error'   # any SDK call without result.ok / value / error in nearby lines

# 4. Smoke-test a read flow before a signed flow.
#    sodax.config.findSupportedTokenBySymbol(...) etc. — no wallet needed.
```

## Done criteria

- [ ] The tokens offered to users come from the list the flow validates against: the installed SDK's lists for `sodax.<feature>.*`, the backend's `getTokens()` for `sodax.api.*`.
- [ ] Every `await sodax.<feature>.<method>(...)` is followed by `if (!result.ok)` branching.
- [ ] No `try/catch` wraps SDK calls expecting to catch `RELAY_TIMEOUT` / `EXECUTION_FAILED`.
- [ ] No `import` from `@sodax/sdk/dist/...`.
- [ ] No standalone `@sodax/types` dependency in `package.json`.
- [ ] Consumer typecheck (`pnpm tsc --noEmit`) is clean.
