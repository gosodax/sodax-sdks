---
title: "Swaps"
icon: rotate
generatedFrom: packages/sdk/docs/SWAPS.md
---

The swap module provides abstractions for interacting with cross-chain Intent Smart Contracts, the solver API, and the Relay API.

All swap operations are accessed through the `swaps` property of a `Sodax` instance:

```typescript
import { Sodax } from '@sodax/sdk';

const sodax = new Sodax();

// All swap methods are available through sodax.swaps
const quote = await sodax.swaps.getQuote(quoteRequest);
```

> **`sodax.swaps` vs `sodax.api.swaps`.** This page documents `sodax.swaps` (`SwapService`) — the end-to-end intent orchestrator that creates, relays, and finalizes swaps on-chain. The lower-level typed HTTP client for the backend Swaps API (quote, create-intent, submit-tx, status, fees — 21 endpoints) is `sodax.api.swaps` (`SwapsApiService`); see [`SWAPS_API.md`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/SWAPS_API.md).

## Using SDK Config and Constants

The SDK includes predefined configurations of supported chains, tokens, and other relevant information.
All configurations are reachable through the `config` property of the `Sodax` instance.

```typescript
import { Sodax, ChainKeys } from '@sodax/sdk';
import type { SpokeChainKey, XToken } from '@sodax/sdk';

const sodax = new Sodax();

// The current SDK keeps packaged defaults merged with constructor overrides.
await sodax.initialize();

// All supported spoke chain keys
const spokeChains: SpokeChainKey[] = sodax.config.getSupportedSpokeChains();

// Supported swap tokens for a specific spoke chain key
const supportedTokens: readonly XToken[] = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BSC_MAINNET);

// All supported swap tokens across every spoke chain
const allTokens: Record<SpokeChainKey, readonly XToken[]> = sodax.swaps.getSupportedSwapTokens();
```

These lists, and the tokens `sodax.swaps` accepts, are the ones bundled with your `@sodax/sdk` version. For a token listed after your release, see [Where supported tokens come from](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#where-supported-tokens-come-from).

### Production and staging token lists

Monad makes a direct transfer to the relay-derived deposit address. The swap does not use an asset-manager allowance on Monad. MON and USDC on Monad are production swap tokens.

`getSupportedSolverTokens(chainKey)` returns production tokens.
`getStagingSolverTokens(chainKey)` returns production tokens plus staging-only tokens.
`stagingSwapSupportedTokens[chainKey]` contains only the staging additions. Selecting
one of these lists does not configure the solver endpoint; use the matching solver
environment. `isSwapSupportedToken` accepts the union, so it is not a production-readiness check.

A token promoted to production remains available in the complete staging set.
Use `getStagingSolverTokens` to check staging availability; absence from the
staging-only list does not mean the token is unavailable in staging.

Swap membership and money-market support are configured independently of the
canonical hub vault registry. Registering a vault does not enable either feature.
The `sodaXRP`, `sodaRLUSD`, `sodaZEC` and `sodaTON` vaults are production swap tokens on Sonic; `sodaTRX` is staging-only.
For tokens without a separate vault, `vault === hubAsset` represents the direct
hub asset; it does not create a vault.

```typescript
import { ChainKeys, getStagingSolverTokens } from '@sodax/sdk';

const stagingTokens = getStagingSolverTokens(ChainKeys.SOLANA_MAINNET);
```

### RWA classification and token logos

`XToken.isRwa === true` marks a registered tokenized stock, ETF or commodity,
including registered cross-chain representations. An omitted flag means no RWA
classification is declared; it is not a general-purpose crypto/stablecoin taxonomy.
Chain membership and symbol spelling do not determine RWA status.

Use `isRealWorldAsset({ chainKey, address })` to resolve metadata from the packaged
SDK registry when your token data comes from an API without the flag. It returns
false for unknown chains or addresses, ignores symbols, and compares EVM addresses
case-insensitively while preserving non-EVM identifier casing. It does not read
custom constructor config or validate swap/money-market support. New registry
metadata requires an SDK update; it does not automatically update backend payloads.

```typescript
import { ChainKeys, getSupportedSolverTokens, isRealWorldAsset, tokenLogo } from '@sodax/sdk';

const tokens = getSupportedSolverTokens(ChainKeys.ROBINHOOD_MAINNET);
const rwaTokens = tokens.filter(isRealWorldAsset);
const rows = tokens.map(token => ({
  symbol: token.symbol,
  isRwa: isRealWorldAsset(token),
  logo: tokenLogo(token.symbol),
}));
```

For API responses using `xChainId`, pass it as `chainKey` alongside the token's
on-chain `address`. Resolve each chain/address before grouping directory rows;
keep feature support and UI visibility filters separate from classification.

`tokenLogo(symbol)` serves shared PNGs from the SDK repository's `main` branch.
Robinhood equity/ETF entries use the Robinhood mark; xStocks retain their own
artwork. Image replacements become available after merge, subject to caching,
without an SDK release. Consumers must use these URLs to receive the replacements.

## Available Methods

All swap methods are accessible through `sodax.swaps`:

### Quote & Fee Methods

- `getQuote(payload)` — Request a price quote from the solver API
- `getPartnerFee(inputAmount)` — Calculate the partner fee for a given input amount
- `getSolverFee(inputAmount)` — Return the maximum solver protocol fee (0.1%) for a given input amount; the actual fee is 0.01% to 0.1% depending on the solver's route
- `getSwapDeadline(offset?)` — Compute an absolute deadline timestamp for an intent

### Intent Creation & Execution

- `swap(params)` — Full end-to-end swap (recommended — handles all steps automatically); signed execution only
- `swapWithApproval(params)` — `swap` with the source-token approval folded in; one signature on an EIP-5792 wallet (see [Approve and Swap in One Signature](#approve-and-swap-in-one-signature)); signed execution only
- `createIntent(params)` — Create an intent on the source spoke chain; supports both signed (`raw: false`) and raw (`raw: true`) modes
- `createLimitOrder(params)` — Full end-to-end limit order (no deadline, must be cancelled manually); signed execution only
- `createLimitOrderIntent(params)` — Create a limit order intent only (no relay/solver notify); supports raw and signed modes
- `submitIntent(payload)` — Submit a spoke tx to the relay API (low-level, called automatically by `swap` on its fallback path)
- `postExecution(request)` — Notify the solver that an intent is live on the hub chain (low-level, called automatically by `swap` on its fallback path)

Driving these steps yourself instead of calling `swap`? See [Migrate a manual swap to the backend submit-tx flow](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATE_SWAP_TO_SUBMIT_TX.md).

#### Backend 2-step submit

By default `swap()` uses a backend-driven 2-step flow (`swaps.useBackendSubmitTx`, default `true`): after `createIntent` broadcasts the intent tx, `swap()` hands the tx hash to the backend (`sodax.api.swaps.submitTx`), which relays + post-executes server-side; the SDK polls submit-tx status and returns the same `SwapResponse`. The SDK does **not** verify the tx on-chain first — the backend runs its own verification, so waiting for a client-side confirmation would delay every backend success by the source chain's confirmation wait and could fail a swap the backend would have completed. `verifyTxHash` therefore runs only on the client-side path. Set `new Sodax({ swaps: { useBackendSubmitTx: false } })` to force the fully client-side relay path. An MPC-relay source (one of the chains in [`MpcRelayChainMap`](https://github.com/gosodax/sodax-sdks/blob/main/packages/types/src/chains/chains.ts): Tron, XRP Ledger, Monad, TON, Zcash and Cardano) skips the backend and settles client-side, since the backend relays only through the intent relay.

On **any** non-success (submission rejected, terminal `failed`/abandoned, or poll timeout) `swap()` **falls back** to the client-side relay so the swap still completes — identical `SwapResponse` either way. This is **safe**: re-relaying / re-posting an already-processed swap is idempotent — the relay dedups and returns the existing `executed` packet, and the solver re-affirms the intent (no double-fill), verified live by `e2e-tests/e2e-relay.test.ts`. It also matters in practice: the backend keeps processing at its own pace after the SDK gives up, so the two relays can race. Each attempt gets its own `timeout` — see [How `timeout` bounds each attempt](#how-timeout-bounds-each-attempt). `useBackendSubmitTx` lives on `swaps` alongside `partnerFee` (not part of the backend `SodaxDefaultConfig`). See [CONFIGURE_SDK.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#backend-submit-tx-2-step-swapsusebackendsubmittx).

#### How `timeout` bounds each attempt

`timeout` (defaults to `DEFAULT_RELAY_TX_TIMEOUT`) is a **per-attempt** budget, not an end-to-end deadline. The backend attempt — the submit POST plus the status poll — gets it, and if that attempt does not complete the client-side relay wait gets a fresh one. A stalled backend therefore cannot shorten the fallback's relay wait, and raising `timeout` grows both.

Each phase is bounded by a different thing:

| Phase | Bound |
| --- | --- |
| `createIntent` — build, sign, broadcast, optional simulation | **not** bounded by `timeout` |
| Backend attempt — submit POST + status poll | `timeout` |
| ↳ any single backend request within it | `min(budget left in the attempt, api.timeout)` |
| On-chain verification — client-side path only | the source chain's `pollingConfig.maxTimeoutMs` |
| Relay wait — client-side path only, starts after verification | `max(timeout, RELAY_FALLBACK_FLOOR_MS)` |
| ↳ each MPC-relay leg, added to the worst case below | at least the source spoke's settlement floor: 5 min for Tron, XRP Ledger, Monad and TON, 15 min for Zcash and Cardano (`<CHAIN>_SETTLEMENT_FLOOR_MS` in each [spoke service](https://github.com/gosodax/sodax-sdks/tree/main/packages/sdk/src/shared/services/spoke)) |
| `postExecution` — solver notify, client-side path only | **not** bounded by `timeout` |

Read the constants from source rather than memorising them: `DEFAULT_RELAY_TX_TIMEOUT`, `DEFAULT_BACKEND_API_TIMEOUT` and per-chain `pollingConfig` live in [`@sodax/types`](https://github.com/gosodax/sodax-sdks/tree/main/packages/types/src), and `RELAY_FALLBACK_FLOOR_MS` in [`IntentRelayApiService.ts`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/src/shared/services/intentRelay/IntentRelayApiService.ts). Verification timeouts differ widely by chain — Stacks alone is several times Sui's — so derive them per chain from `chains.ts`.

**On the per-request bound.** `api.timeout` is configurable — `new Sodax({ api: { timeout } })` moves every backend service, and an `api.swapsApiConfig` slice moves swaps alone (there is no `bridgeApiConfig` slice; see [CONFIGURE_SDK.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#backend-api-api)). The packaged default is `DEFAULT_BACKEND_API_TIMEOUT`, and a non-positive value disables the backend submit-tx path outright. Which side of the `min` binds decides whether a stalled request retries: while `api.timeout` is the smaller bound the poll retries within the attempt, but once the attempt's remaining budget drops below it, **a single stalled request can consume the rest of the attempt**. The clamp guarantees a request can never be configured to outlive the attempt — not that the attempt survives a slow request.

**Worst-case wall-clock**, when the backend accepts the submission and then never finishes:

```
createIntent + timeout (backend attempt) + verification + max(timeout, RELAY_FALLBACK_FLOOR_MS) + postExecution
```

Only the two `timeout` terms are yours to tune. Opting out with `useBackendSubmitTx: false` drops the backend-attempt term entirely.

### Intent Management

- `getIntent(txHash)` — Retrieve an `Intent` from a hub-chain transaction hash
- `getFilledIntent(txHash)` — Retrieve the fill state of an intent from the solver's fill tx hash
- `getIntentSubmitTxExtraData(params)` — Rebuild the relay extra data (`address` + `payload`) for a Solana/Bitcoin intent from a hub-chain tx hash or an `Intent`; byte-identical to the `relayData` that `createIntent` returned
- `reconstructRelayData(intent)` — The same relay extra data, derived offline from a fully-populated `Intent` (no RPC call)
- `getSolvedIntentPacket(params)` — Poll the relayer until a solved intent's fill packet arrives on the destination chain. An MPC-relay destination has no packet, so this fails for one
- `waitForIntentDelivery(params)` — Wait for a solved intent's output on any destination, returning `dstTxHash` as the confirmed fill tx on the hub (Sonic), with the relay packet, or on an MPC-relay destination with the release of the fill's hub tx, which it notifies the MPC relay of first. Pass `recipient: intent.dstAddress` for an MPC-relay destination: a solver can pay several intents to that chain in one fill, and without `recipient` such a fill fails rather than guessing. When the fill pays that recipient more than once, it waits on every such release and lists them in `releases`
- `getIntentHash(intent)` — Compute the keccak256 hash of an intent (its on-chain ID)
- `getStatus(request)` — Poll the solver API for current intent execution status
- `getDetailedStatus(params)` — Read a swap's status from its **source-chain** tx hash; routes to the backend record or the solver, whichever can answer
- `cancelIntent(params)` — Cancel an active intent and wait for hub confirmation
- `createCancelIntent(params)` — Build (and optionally broadcast) only the cancel tx; supports raw and signed modes
- `getCancelIntentRelayData(intent)` — Relay extra data (`address` + `payload`) for manually relaying a Solana cancel tx
- `cancelLimitOrder(params)` — Alias for `cancelIntent` with domain-specific naming

### Token Approval

- `isAllowanceValid(params)` — Whether the swap is ready to send: the source allowance covers `inputAmount`, and the refund and payout recipients can receive
- `approve(params)` — Approve token spend (EVM/Sonic/Stellar); supports raw and signed modes
- `getApprovalStrategy(params)` — Which path `swapWithApproval` would take: `'not-required'`, `'atomic-batch'` (one signature) or `'sequential'`

### Utility Methods

- `getSupportedSwapTokensByChainId(chainId)` — Get supported swap tokens for a spoke chain
- `getSupportedSwapTokens()` — Get all supported swap tokens per chain
- `estimateGas(params)` — Estimate gas for a raw transaction on any spoke chain
- `getSwapSpeedTier({ srcToken, dstToken })` — Offline estimate of how fast a token pair will settle

## Core Concepts

### `srcChainKey` / `dstChainKey`

All action params use `srcChainKey` and `dstChainKey` (not `srcChain` / `dstChain`). These are `SpokeChainKey` strings from `ChainKeys.*`.

The on-chain `Intent` struct has `Intent.srcChain` / `Intent.dstChain` as `IntentRelayChainId` (bigint relay IDs) — these are different from the action param fields and should not be confused with them.

### Signed vs Raw Mode (`raw: true / false`)

Methods that accept a `raw` flag return different types depending on the value:

- **`raw: false`** (default) — requires a `walletProvider` matching the source chain type; signs and broadcasts the transaction; returns a tx hash.
- **`raw: true`** — `walletProvider` must be absent (passing one is a compile error); returns an unsigned raw transaction payload.

TypeScript enforces this at compile time via the `WalletProviderSlot<K, Raw>` discriminated union:

```typescript
// Signed execution — walletProvider required, chain-narrowed by srcChainKey
await sodax.swaps.createIntent({
  params: { srcChainKey: ChainKeys.BSC_MAINNET, ...otherParams },
  walletProvider: evmWalletProvider, // must be IEvmWalletProvider for BSC
});

// Raw mode — walletProvider must be absent
await sodax.swaps.createIntent({
  params: { srcChainKey: ChainKeys.BSC_MAINNET, ...otherParams },
  raw: true,
  // walletProvider here would be a compile error
});
```

**Methods with raw support:** `createIntent`, `createLimitOrderIntent`, `createCancelIntent`, `approve`

**Methods without raw support (signed execution only):** `swap`, `createLimitOrder`, `cancelIntent`, `cancelLimitOrder`

### `ChainKeys.*` Constants

All chain identifiers come from `ChainKeys`:

```typescript
import { ChainKeys } from '@sodax/sdk';

ChainKeys.BSC_MAINNET         // '0x38.bsc'
ChainKeys.ARBITRUM_MAINNET    // '0xa4b1.arbitrum'
ChainKeys.ETHEREUM_MAINNET    // 'ethereum'
ChainKeys.SOLANA_MAINNET      // 'solana'
ChainKeys.SONIC_MAINNET       // 'sonic'  (hub chain)
```

### `Result<T>` — No Throws Across Service Boundaries

Every public async method returns `Promise<Result<T, E>>`:

```typescript
type Result<T, E = Error | unknown> =
  | { ok: true; value: T }
  | { ok: false; error: E };
```

Check `result.ok` before accessing `result.value` or `result.error`. **For the swap module's user-facing methods**, the error type is narrowed to `SodaxError<NarrowCode>` per method — see "Error Handling" below.

### Error Handling

The swap module's three core methods (`swap`, `createIntent`, `postExecution`) return a deterministic, narrow `SodaxError` union. `createLimitOrder` / `createLimitOrderIntent` inherit the same shape because they delegate.

#### The canonical error: `SodaxError<C>`

All swap-module errors are instances of `SodaxError`, exported from `@sodax/sdk`:

```typescript
import { SodaxError, isSodaxError } from '@sodax/sdk';

class SodaxError<C extends SodaxErrorCode = SodaxErrorCode> extends Error {
  readonly code: C;                  // string-literal discriminator
  readonly cause?: unknown;          // ES2022 cause chain
  readonly context?: Record<string, unknown>;
  toJSON(): { name, code, feature, message, stack, context, cause };
}

function isSodaxError(e: unknown): e is SodaxError;
```

**Rules:**

- Discriminate on `error.code` — never on `error.message` (the message is a human-readable explanation, not a stable contract).
- `error.cause` walks the underlying error chain (ES2022). Loggers like Sentry/Pino/Datadog walk this automatically.
- `error.context` carries structured metadata: `srcChainKey`, `dstChainKey`, `phase`, plus per-code extras (`solverCode`, `relayCode`, `field`, …).
- `error.toJSON()` is the canonical logger surface: `JSON.stringify(error)` invokes it automatically and produces a logger-safe payload (bigints in `context` are coerced to strings, cause walked depth-3, no circular hazards).
- Use `isSodaxError(e)` instead of `instanceof SodaxError` in dapp/app code — it survives duplicate-bundle and dual-package scenarios.

#### Per-method error code unions

| Method | Error type | Codes |
|---|---|---|
| `swap` | `SwapError` | `USER_REJECTED`, `VALIDATION_FAILED`, `INTENT_CREATION_FAILED`, `TX_VERIFICATION_FAILED`, `TX_SUBMIT_FAILED`, `RELAY_TIMEOUT`, `RELAY_FAILED`, `EXECUTION_FAILED`, `EXTERNAL_API_ERROR`, `UNKNOWN` |
| `createIntent` / `createLimitOrderIntent` | `SwapCreateIntentError` | `USER_REJECTED`, `VALIDATION_FAILED`, `INTENT_CREATION_FAILED`, `UNKNOWN` |
| `postExecution` | `PostExecutionError` | `EXECUTION_FAILED`, `EXTERNAL_API_ERROR`, `UNKNOWN` |
| `createLimitOrder` | `SwapError` | (same as `swap`) |
| `swapWithApproval` | `SwapWithApprovalError` (guard `isSwapWithApprovalError`) | `swap`'s codes, plus `APPROVE_FAILED` and `ALLOWANCE_CHECK_FAILED` |
| `getApprovalStrategy` | `ApprovalStrategyError` | `ALLOWANCE_CHECK_FAILED` |

**Important:** `postExecution` alone never emits relay/verify codes — those appear only on `swap` because only `swap` orchestrates verify + relay. Don't write a unified switch that handles both with the same union. Note that `swap` orchestrates verify + relay only on the **client-side path** (the fallback, or `useBackendSubmitTx: false`), so `TX_VERIFICATION_FAILED` and `phase: 'verify'` never surface on a swap the backend completes.

#### Standard `context` fields

```typescript
{
  srcChainKey?: SpokeChainKey;
  dstChainKey?: SpokeChainKey;
  phase?: 'validate' | 'intentCreation' | 'verify' | 'submit' | 'relay' | 'approve' | 'lookup' | 'execution' | 'postExecution';
  // Only on EXTERNAL_API_ERROR:
  api?: 'solver';                // discriminator for upstream API errors (used as Sentry/Datadog tag)
  solverCode?: SolverIntentErrorCode;
  solverDetail?: SolverErrorResponse['detail'];
  // Only on RELAY_TIMEOUT / TX_SUBMIT_FAILED / RELAY_FAILED:
  relayCode?: 'SUBMIT_TX_FAILED' | 'RELAY_TIMEOUT' | 'RELAY_POLLING_FAILED' | 'UNKNOWN';
  // Only on VALIDATION_FAILED:
  field?: string;
  reason?: string;
  // On `swap` failures after the source tx was broadcast (TX_VERIFICATION_FAILED, the relay codes,
  // and postExecution failures) — the tx to keep reading status for with `getDetailedStatus`:
  srcTxHash?: string;
  // On postExecution failures: the hub tx that registered the intent, to notify the solver again with:
  dstTxHash?: string;
  // swapWithApproval only:
  action?: 'swapWithApproval';
  approvalStrategy?: 'atomic-batch' | 'sequential';
  batchId?: string;            // the wallet's EIP-5792 batch id, once it accepted the batch
  statusCode?: number;         // EIP-5792 status code of a failed batch
  approveTxHash?: string;      // an approval that did not confirm
}
```

On intent-relay sources, if backend submit-tx accepted the deposit, it may keep processing after `swap()` returns an error. Keep polling `getDetailedStatus` with `error.context.srcTxHash` and `srcChainKey`.

On an MPC-relay source, the backend submit-tx path is skipped. If `INTENT_CREATION_FAILED`, `RELAY_TIMEOUT` or another settlement failure carries `context.srcTxHash`, use the source spoke's deposit wait (`sodax.spoke.<chain>.waitForDeposit(srcTxHash)`, where `<chain>` is `tron`, `xrp`, `monad`, `ton`, `zcash` or `cardano`) to notify the relay and wait for the hub mint. On timeout, back off and repeat the wait with the same source hash. Once the result is successful and `value.txs?.hubMint?.hash` is a hex hash (check with viem's `isHex`), call `sodax.swaps.postExecution({ intent_tx_hash: hubMintHash })`. Check the returned Result and retry a failed notification with the same hub hash. After notification succeeds, poll `getDetailedStatus` using the original source hash. Do not create another swap or deposit.

GemWallet can return an `xrp-payment` recovery handle without a hash. Use XRP Ledger `account_tx` to find the original validated, successful Payment. Match the sending account, reserve destination, memo, and amount, using the attempt time to locate the relevant ledger range. For an initial search, inspect validated ledgers closed from one minute before to five minutes after `attemptedAtMs`. This limits the search only and cannot prove the Payment failed. If the range yields no unique match, stop automatic recovery and keep the attempt pending for operator reconciliation. Once you identify the original hash, follow the inbound settlement and solver notification steps above.

A failed solver notification also requires action (`EXECUTION_FAILED` /
`EXTERNAL_API_ERROR` with `phase: 'postExecution'`). Unless the backend took the swap, nothing else notifies the
solver, and the intent expires unfilled. Notify it again with the hub tx the error carries — the solver only
re-affirms an intent it already has — then keep polling:

```typescript
// dstTxHash: error.context.dstTxHash
await sodax.swaps.postExecution({ intent_tx_hash: dstTxHash });
```

#### Discrimination example

```typescript
import { isSodaxError, SolverIntentErrorCode, type SwapError } from '@sodax/sdk';

const result = await sodax.swaps.swap({ params, walletProvider });

if (!result.ok) {
  const err: SwapError = result.error;

  switch (err.code) {
    case 'VALIDATION_FAILED':
      // Human-readable reason in err.message; structured details in err.context.
      console.error('Bad input:', err.message);
      break;

    case 'INTENT_CREATION_FAILED':
      // Spoke deposit / intent construction failed.
      console.error('Intent creation failed:', err.cause);
      break;

    case 'TX_VERIFICATION_FAILED':
      // Spoke tx could not be verified on-chain.
      break;

    case 'TX_SUBMIT_FAILED':
      // CRITICAL: spoke tx landed but relay submission failed. Persist the spoke tx hash
      // and retry submission — funds may otherwise be inaccessible.
      console.error('Relay submit failed; retry needed:', err.context?.relayCode);
      break;

    case 'RELAY_TIMEOUT':
      // Relay packet didn't confirm in time. Resume settlement with the original hash using the recovery steps above.
      break;

    case 'RELAY_FAILED':
      // Polling-side failure or unrecognised relay error. Distinguish via err.context.relayCode:
      //   - 'RELAY_POLLING_FAILED' — the polling endpoint failed (network down, malformed
      //     response). The packet's actual status is unknown; query the hub directly to confirm.
      //   - 'UNKNOWN' — forward-compat fallback for new relay error codes.
      break;

    case 'EXECUTION_FAILED':
      // Solver notify failed at the transport layer (network down, etc.).
      break;

    case 'EXTERNAL_API_ERROR': {
      // Solver returned a typed error. Original SolverIntentErrorCode is in context.
      const solverCode = err.context?.solverCode as SolverIntentErrorCode | undefined;
      if (solverCode === SolverIntentErrorCode.NO_PATH_FOUND) {
        // …
      }
      break;
    }

    case 'UNKNOWN':
      console.error('Unexpected error:', err.cause);
      break;
  }
}
```

#### Relay-layer contract

The lower-level relay helpers `relayTxAndWaitPacket` and `submitTransaction` (in `packages/sdk/src/shared/services/intentRelay/IntentRelayApiService.ts`) emit three stable error message strings on failure: `'SUBMIT_TX_FAILED'`, `'RELAY_TIMEOUT'` and `'RELAY_POLLING_FAILED'`. These are exported as `RELAY_ERROR_CODES` and form a public contract. Only `dex` consumes them directly; every other feature module maps them into a typed `SodaxError` via `mapRelayFailure`.

The swap module wraps these via the unified `mapRelayFailure`, surfacing the original code on `error.context.relayCode` so swap callers don't need to inspect `error.cause.message`.

#### Migration from pre-`SodaxError` (breaking)

If you were on the previous `Error.message`-based pattern:

| Before | After |
|---|---|
| `result.error instanceof Error && result.error.message === 'POST_EXECUTION_FAILED'` | `result.error.code === 'EXECUTION_FAILED'` |
| `result.error.message === 'RELAY_TIMEOUT'` | `result.error.code === 'RELAY_TIMEOUT'` |
| `result.error.message === 'SUBMIT_TX_FAILED'` | `result.error.code === 'TX_SUBMIT_FAILED'` |
| `(result.error as SolverErrorResponse).detail.code` (from `postExecution`) | `result.error.context?.solverCode` |
| `(result.error as SolverErrorResponse).detail` | `result.error.context?.solverDetail` |
| Prose `error.message` for invariants | `error.code === 'VALIDATION_FAILED'`; the prose stays on `error.message` |

The full `SolverErrorResponse` payload is preserved on `error.context.solverDetail`, so anything you read from `.detail.*` previously is still reachable.

Other swap methods (`getQuote`, `getStatus`, `submitIntent`, etc.) and other modules (`moneyMarket`, `bridge`, `dex`, …) **retain their legacy error shapes in this release** — they still use the `Error | unknown` / `SolverErrorResponse` patterns documented per-module, rather than migrating to `SodaxError`. Cancel's errors are described under [Cancel Limit Order / Cancel Intent](#cancel-limit-order--cancel-intent).

---

## Request a Quote

Requesting a quote requires the user's input amount scaled by the token's decimals. All token addresses and decimals are available via `sodax.config`.

The quoting API supports a single quote type, `'exact_input'` — the user specifies the amount to swap and the solver returns the amount they receive. There is no "exact output" mode; the API rejects any other value.

```typescript
import { Sodax, ChainKeys } from '@sodax/sdk';
import type { SolverIntentQuoteRequest, SolverErrorResponse } from '@sodax/sdk';

const sodax = new Sodax();

const bscEthToken = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8';  // ETH on BSC
const arbWbtcToken = '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f'; // wBTC on Arbitrum

const quoteRequest = {
  token_src: bscEthToken,
  token_dst: arbWbtcToken,
  token_src_blockchain_id: ChainKeys.BSC_MAINNET,
  token_dst_blockchain_id: ChainKeys.ARBITRUM_MAINNET,
  amount: 1_000_000_000_000_000n, // 1 WETH (18 decimals)
  quote_type: 'exact_input',
} satisfies SolverIntentQuoteRequest;

const result = await sodax.swaps.getQuote(quoteRequest);

if (result.ok) {
  const { quoted_amount } = result.value;
  console.log('Quoted amount:', quoted_amount);
} else {
  // result.error is SolverErrorResponse — check result.error.detail.code
  console.error('Quote failed:', result.error);
}
```

**Note:** `getQuote` automatically deducts the configured partner fee from `payload.amount` before forwarding to the solver, so the returned `quoted_amount` reflects the net output the user actually receives.

---

## Intent Parameters

### `CreateIntentParams<K>`

```typescript
import type { CreateIntentParams } from '@sodax/sdk';
import { ChainKeys } from '@sodax/sdk';

const createIntentParams = {
  inputToken: '0x...',           // Input token address on the source spoke chain
  outputToken: '0x...',          // Output token address on the destination spoke chain
  inputAmount: 1_000_000n,       // Gross input amount (fee will be deducted from this)
  minOutputAmount: 900_000n,     // Minimum acceptable output amount
  deadline: 0n,                  // Unix timestamp after which intent expires (0 = no expiry)
  allowPartialFill: false,       // Whether the intent can be partially filled
  srcChainKey: ChainKeys.BSC_MAINNET,       // Source chain key
  dstChainKey: ChainKeys.ARBITRUM_MAINNET,  // Destination chain key
  srcAddress: '0x...',           // User's address on the source chain
  dstAddress: '0x...',           // Recipient address on the destination chain
  solver: '0x0000000000000000000000000000000000000000', // Optional: Specific solver (address(0) = any)
  data: '0x',                    // Additional arbitrary data
} satisfies CreateIntentParams<typeof ChainKeys.BSC_MAINNET>;
```

#### Refund address

Use `refundAddress` when your contract makes the deposit for a user, such as a router, but must not keep funds that come back. An intent that is not filled refunds its input to the intent's source address. By default that is `srcAddress`, your contract. With a `refundAddress`, the refund goes to the user instead.

```typescript
const deadline = await sodax.swaps.getSwapDeadline();
if (!deadline.ok) throw deadline.error;

const params = {
  ...createIntentParams,
  srcAddress: routerContract,    // Deposits, approves and owns the intent
  refundAddress: userAddress,    // Receives the refund if the intent is not filled
  deadline: deadline.value,      // Required with a refundAddress
} satisfies CreateIntentParams<typeof ChainKeys.BSC_MAINNET>;
```

How the swap flow treats it:

1. **Readiness.** [`isAllowanceValid`](#token-approval-flow) checks that the refund address can receive `inputToken`, instead of `srcAddress`. It needs room for `inputAmount` less the partner fee.
2. **Create.** `createIntent` stores the refund address as the intent's source address. `srcAddress` still makes the deposit, grants the approval and owns the intent: its hub wallet is `intent.creator`.
3. **Filled.** The refund address plays no part.
4. **Not filled.** Before the deadline, only the owner can [cancel](#cancel-limit-order--cancel-intent). A contract owner sends the cancel itself: build it with [`createCancelIntent`](#build-cancel-intent-raw-or-signed--no-relay-wait) and `raw: true`, with the contract as `params.srcAddress`. Once the deadline passes, SODAX cancels the intent on the hub and the refund reaches the refund address, with no action from you or the user.

The refund address cannot cancel the intent, before or after the deadline: `createCancelIntent` refuses any sender that does not own it.

Rules `createIntent` enforces, each failing with `VALIDATION_FAILED` and `context.field: 'refundAddress'`:

- **A deadline is required.** Without one, only the owner could ever cancel, so the user might never get the refund.
- **The address must encode on `srcChainKey`.** On an EVM chain it must be a valid, non-zero address. On TON it is the wallet's ed25519 public key in hex. The check is by format only: it does not confirm the address is a mainnet one or that anyone can spend from it, and NEAR, Sui and TON each accept some addresses of other chain families.
- **Not for limit orders or leverage-yield vault swaps.** Limit orders have no deadline, so `CreateLimitOrderParams` has no `refundAddress`. Vault swaps refuse one.

A refund address equal to `srcAddress` is ignored, so integrators that always fill the field need no deadline for it. Bitcoin TRADING mode is the exception: there the deposit comes from the trading address, so a personal-wallet refund address is a real redirect and follows the rules above.

From an MPC-relay source an intent cannot be cancelled at all. The refund comes only after the deadline, once the relay is notified of the hub cancel (see [The solver answer is reconciled](#the-solver-answer-is-reconciled)).

### `CreateLimitOrderParams<K>`

Same as `CreateIntentParams` but `deadline` is optional (it is forced to `0n` by `createLimitOrder` / `createLimitOrderIntent`):

```typescript
import type { CreateLimitOrderParams } from '@sodax/sdk';

const limitOrderParams = {
  inputToken: '0x...',
  outputToken: '0x...',
  inputAmount: 1_000_000n,
  minOutputAmount: 900_000n,
  // deadline omitted — will be set to 0n automatically
  allowPartialFill: false,
  srcChainKey: ChainKeys.BSC_MAINNET,
  dstChainKey: ChainKeys.ARBITRUM_MAINNET,
  srcAddress: '0x...',
  dstAddress: '0x...',
  solver: '0x0000000000000000000000000000000000000000', // optional solver address
  data: '0x',
} satisfies CreateLimitOrderParams<typeof ChainKeys.BSC_MAINNET>;
```

---

## Get Fees

### Partner Fee

```typescript
// Calculate partner fee for a given input amount
const inputAmount = 1_000_000_000_000_000n; // 1 WETH (18 decimals)
const partnerFee = sodax.swaps.getPartnerFee(inputAmount);

console.log('Partner fee:', partnerFee);               // Returns 0n if no partner fee configured
console.log('Net swap amount:', inputAmount - partnerFee);
```

The partner fee is deducted from the input amount before the intent is created. If no partner fee is configured on the `Sodax` instance, `getPartnerFee` returns `0n`.

### Solver Fee

```typescript
// Maximum solver protocol fee (0.1%) for this input
const inputAmount = 1_000_000_000_000_000n;
const solverFee = sodax.swaps.getSolverFee(inputAmount);

console.log('Max solver fee (0.1%):', solverFee);
```

The actual protocol fee is 0.01% to 0.1% of the input, depending on the route the solver takes, so it cannot be predicted ahead of time. It is already included in the quote, along with the gas cost of delivering the tokens, which makes small trades look more expensive as a percentage.

---

## Get Swap Deadline

Fetches the current hub-chain (Sonic) block timestamp and adds a deadline offset. Pass the result as `CreateIntentParams.deadline`.

```typescript
// Default 5-minute offset (DEFAULT_DEADLINE_OFFSET = 300 seconds)
const deadlineResult = await sodax.swaps.getSwapDeadline();
if (deadlineResult.ok) {
  console.log('Deadline (5 min from now):', deadlineResult.value);
}

// Custom 10-minute offset
const customDeadlineResult = await sodax.swaps.getSwapDeadline(600n); // 600 seconds
if (customDeadlineResult.ok) {
  const createIntentParams = {
    // ...
    deadline: customDeadlineResult.value,
    // ...
  };
}
```

For limit orders, pass `deadline: 0n` directly to `createIntent` (or use `createLimitOrder` / `createLimitOrderIntent` which force `0n` automatically).

---

## Get Swap Speed Tier

Offline, rule-based estimate of how fast a `srcToken` → `dstToken` swap will settle. It is derived purely from SDK config — **no network, on-chain, or backend call** — so it is safe to call synchronously while rendering a quote. Swaps that **receive** a token whose `vault` is a money-market reserve (sodaAsset) settle faster, and some source chains add or remove a fixed number of seconds.

```typescript
const { tier, estimatedSeconds } = sodax.swaps.getSwapSpeedTier({ srcToken, dstToken });

console.log(tier); // 'fast' | 'normal' | 'slow'
console.log(estimatedSeconds); // e.g. 20
```

`estimatedSeconds` is the source of truth; `tier` is bucketed from it. The rules: a fast base (20s) applies when the **received** token's (`dstToken`) `vault` is a money-market reserve that is not a real-world asset (tokenized stock vaults are collateral-only reserves and do not count), otherwise the base is 40s. Selling a sodaAsset for a token that is not one gets the 40s base. The source chain then adjusts the base: Ethereum adds 35s, XRP adds 15s and Sonic subtracts 10s. The destination chain does not change the estimate. The reserve check is on `XToken.vault`, not `XToken.hubAsset` — the two differ for most tokens, and only the vault is a reserve address. The values are exported as `SPEED_TIER_SECONDS` and `SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS`.

The estimate is a typical (median) time, not a guarantee: about half of swaps take longer. It runs from the moment the source transaction hash is handed to SODAX until the solver fill. It does not include signing and sending the source transaction, or the payout on the destination chain, so the user waits longer than `estimatedSeconds` in total. Bitcoin as a source chain has not been measured: it gets the plain base, and its confirmations usually take much longer than that.

---

## Token Approval Flow

`swap()` and `createIntent()` do not approve the input token for you. Before executing, call `isAllowanceValid()` and `approve()` when it returns `false` — or call [`swapWithApproval()`](#approve-and-swap-in-one-signature), which does both. Native gas tokens on EVM need no approval.

`isAllowanceValid()` is `true` only when the whole swap is ready to send:

- **Source allowance**: on the Sonic hub, the ERC-20 allowance to the intents contract covers `inputAmount`; on an EVM spoke, the allowance to the spoke's asset manager does. Other sources have no allowance to grant.
- **Refund recipient** (`refundAddress`, else `srcAddress`) and **payout recipient** (`dstAddress`) can receive the token, by each chain's rule: a Stellar trustline, NEAR storage registration, an XRP Ledger trustline, a Hedera token association (see the chain sections below). The payout trustline needs room for twice `minOutputAmount`.

`approve()` fixes only the source allowance. When the allowance is in place and `isAllowanceValid()` is still `false`, a recipient needs setting up first; `createIntent()` names which. `getApprovalStrategy()` looks at the source allowance alone.

`createIntent()` (and so `swap()`) runs the same check before it builds anything, and refuses with `VALIDATION_FAILED`:

| `context.field` | `context.reason` | Cause |
|---|---|---|
| `inputAmount` | `allowance-insufficient` | The source allowance does not cover `inputAmount` |
| `srcAddress` | `<chain>-<reason>`, e.g. `stellar-no_trustline` | The refund recipient (`srcAddress`, no `refundAddress` given) cannot receive `inputToken` |
| `refundAddress` | `<chain>-<reason>`, e.g. `stellar-no_trustline` | The [refund address](#refund-address) cannot receive `inputToken` |
| `dstAddress` | `<chain>-<reason>`, e.g. `near-storage_unregistered` | The payout recipient cannot receive `outputToken` |
| `srcAddress`, `refundAddress` or `dstAddress` | not set | The address is malformed for its chain. `isAllowanceValid()` fails with the same error |

A failed read (RPC, Horizon or mirror node) makes it fail with `INTENT_CREATION_FAILED` rather than send a swap it could not check. A raw `createIntent()` skips the source allowance, since the caller signs it after approving and `swapWithApproval()` builds it before the approval lands; it still checks both recipients.

```typescript
import { Sodax, ChainKeys } from '@sodax/sdk';
import type { IEvmWalletProvider } from '@sodax/sdk';

// evmWalletProvider comes from wallet-sdk-core (EvmWalletProvider) or
// useWalletProvider({ xChainId: ChainKeys.BSC_MAINNET }) from wallet-sdk-react
declare const evmWalletProvider: IEvmWalletProvider;

const createIntentParams = {
  srcChainKey: ChainKeys.BSC_MAINNET,
  inputToken: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  inputAmount: 1_000_000n,
  srcAddress: await evmWalletProvider.getWalletAddress(),
  // ... other params
};

const allowanceResult = await sodax.swaps.isAllowanceValid({
  params: createIntentParams,
  walletProvider: evmWalletProvider,
});

if (!allowanceResult.ok) {
  console.error('Allowance check failed:', allowanceResult.error);
} else if (!allowanceResult.value) {
  // Approval needed
  const approveResult = await sodax.swaps.approve({
    params: createIntentParams,
    walletProvider: evmWalletProvider,
  });

  if (!approveResult.ok) {
    console.error('Approve failed:', approveResult.error);
  } else {
    console.log('Approval tx hash:', approveResult.value);
    // Wait for the approval tx to be mined before proceeding
  }
}
```

### Raw Approval Transaction

```typescript
// Get raw (unsigned) approval tx data — no walletProvider needed
const approveResult = await sodax.swaps.approve({
  params: createIntentParams,
  raw: true,
});

if (approveResult.ok) {
  const rawTx = approveResult.value; // EvmRawTransaction: { from, to, value, data }
  console.log('Raw approval tx:', rawTx);
}
```

`approve({ raw: true })` always returns exactly one transaction. That is not enough for an ERC-20 of
the 2017 TetherToken lineage — Ethereum USDT is the one in the SODAX token list today — which
rejects an allowance change from one non-zero value to another: a wallet holding a stale allowance
has to send `approve(0)` first. Use `buildApproveTxs` when you build unsigned transactions and want
that case handled:

```typescript
const result = await sodax.swaps.buildApproveTxs({
  params: createIntentParams,
  raw: true,
});

if (result.ok) {
  const { resetTx, approveTx } = result.value;

  if (resetTx) {
    // The approve is not valid until the reset has landed on-chain, so wait for it.
    await waitForTransactionReceipt(await sendTransaction(resetTx));
  }

  await waitForTransactionReceipt(await sendTransaction(approveTx));
}
```

`resetTx` is absent for every other token and for a wallet with nothing approved yet, so the common
path is a single transaction. The transactions are named rather than ordered — there is no index to
map and no way to broadcast them the wrong way round.

### XRP Ledger Trustline

For an XRP Ledger issued-token destination in a swap or leverage-yield vault swap, the SDK requests a current exact-input quote before building the intent. Set `minOutputAmount` to at least half that quote. The destination trustline must have room for twice `minOutputAmount`. A fill above that bound, or a trustline that changes before settlement, can still prevent the release.

The destination account holds one trustline per issued token, and the SDK can set it up. `sodax.spoke.xrp.checkDestination` says whether the account can receive and why not. A `no_trustline` or `trustline_limit` result is fixed by `sodax.spoke.xrp.requestTrustline`, which sends one TrustSet with the largest limit XRPL represents and NoRipple, then resolves once it validates. The TrustSet costs the network fee, and a line that holds no owner reserve on the account's side (a new line, or one the issuer created to authorize the account) also locks one, unless the account owns fewer than two ledger objects, which the XRP Ledger lets set up a trustline for the fee alone: `sodax.spoke.xrp.canAffordTrustline` checks the account's spendable XRP first. Every other refusal (a missing account, a required destination tag, Deposit Authorization, an issuer freeze, transfer fee or required authorization, a deep freeze) needs the account owner or the issuer to act. An issuer that requires authorization reports `trustline_unauthorized` even when the line does not exist yet, because the holder's own TrustSet cannot authorize it.

```typescript
const readiness = await sodax.spoke.xrp.checkDestination({ address, token, amount, maxAmount: amount * 2n });
if (!readiness.ready && (readiness.reason === 'no_trustline' || readiness.reason === 'trustline_limit')) {
  if (await sodax.spoke.xrp.canAffordTrustline({ address, token })) {
    const trustSet = await sodax.spoke.xrp.requestTrustline({ srcAddress: address, token, walletProvider });
    if (!trustSet.ok) console.error(trustSet.error);
  }
}
```

`requestTrustline` needs a wallet provider that implements the optional `IXrpWalletProvider.signTrustSet`. `XrpWalletProvider` does in raw-key mode, and in GemWallet mode when the adapter has `submitTrustSet`, as the bundled connector's does; `raw: true` returns the unsigned TrustSet instead. When the TrustSet may have been sent but its outcome is unknown, the error is an `IndeterminateOutcomeError` carrying its hash: look the hash up before signing again, since every TrustSet costs a fee. In React, `useSwapLifecycle` runs these steps as its `xrpTrustline` setup step.

### Hedera Token Association

A Hedera account receives an HTS token only if it is associated with that token. For a release delivered by SODAX (a swap, bridge, money-market withdraw or borrow), the association must already exist: a free or unlimited automatic association slot is not enough, because using it during delivery costs more gas than the relay's delivery execution provides. HBAR needs no association. Before signing, the SDK refuses a release of an HTS token to a Hedera account that cannot receive it, with `context.reason` set to `hedera-<reason>`.

`sodax.spoke.hedera.checkDestination` reads the Hedera mirror node and says whether the account can receive and why not. A `not_associated` result is fixed by `sodax.spoke.hedera.requestAssociation`, which associates exactly that token: it calls HIP-719 `associate()` on the token's own address through the account's EVM wallet provider, with Hedera's gas estimate plus 20% as the gas limit (MetaMask's own estimate for this call is refused by Hedera's JSON-RPC relay), waits for it to be mined and for the mirror node to show it, and resolves to the transaction hash. The account pays the network fee in HBAR. Each token is associated separately. The other refusals need someone else to act: `account_missing` (no Hedera account at the address yet), `frozen` (the token froze the account), and `kyc_not_granted` (the token requires a KYC grant).

```typescript
const readiness = await sodax.spoke.hedera.checkDestination({ address, token });
if (!readiness.ready && readiness.reason === 'not_associated') {
  const association = await sodax.spoke.hedera.requestAssociation({ srcAddress: address, token, walletProvider });
  if (!association.ok) console.error(association.error);
}
```

`raw: true` returns the unsigned `associate()` call instead. When the association was sent but its receipt could not be read, the error is an `IndeterminateOutcomeError` carrying its hash: look the hash up before signing again, since every association costs a fee. A mirror-node failure makes the check throw, so the SDK refuses the release rather than send one that may fail. The mirror node defaults to `https://mainnet-public.mirrornode.hedera.com`; set `chains.hedera.mirrorNodeUrl` to use another. In React, `useSwapLifecycle` runs the association as its `hederaAssociation` setup step.

### XRP Ledger Stock Tokens

The Robinhood stock tokens on XRP Ledger share one issuer, so each token `address` is `<40-hex currency>:<issuer>`. Take it from `spokeChainConfig[ChainKeys.XRP_MAINNET].supportedTokens`; the issuer address alone names no token. They are production swap tokens, listed in `swapSupportedTokens`. XRP, RLUSD and USDC keep their previous addresses.

### Stellar Trustline

For Stellar as the source chain, `isAllowanceValid` checks that the refund recipient (`srcAddress`, or the [refund address](#refund-address) when given) holds an authorized trustline for `inputToken`, so a refund can land. `approve` adds the trustline for `srcAddress` only: a separate refund address must add its own, with room for the refunded amount. For Stellar as the **destination** chain, the recipient must already exist and hold a trustline for `outputToken` with room for twice `minOutputAmount` (a fill can exceed it), unless the token is trustline-exempt or the recipient is a contract (`C…`) address. `isAllowanceValid` is `false` for any other recipient, and `createIntent` refuses it with `VALIDATION_FAILED` and `context.reason` set to `stellar-<reason>` (`account_not_found`, `no_trustline`, `trustline_unauthorized`, `trustline_limit`). Check ahead with `sodax.spoke.stellar.checkDestination({ address, token, amount })` and fix a `no_trustline` or `trustline_limit` refusal with `sodax.spoke.stellar.requestTrustline`. See [`STELLAR_TRUSTLINE.md`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/STELLAR_TRUSTLINE.md) for details.

### NEAR Storage Registration

A NEAR account receives a NEP-141 token only after a one-time `storage_deposit` on that token's contract; native NEAR needs none. `isAllowanceValid` is `false` for an `outputToken` payout to a NEAR account without that registration, and `createIntent` refuses it with `VALIDATION_FAILED` and `context.reason: 'near-storage_unregistered'`. Check ahead with `sodax.spoke.near.isStorageRegistered(token, accountId)` and fix it with `sodax.spoke.near.registerStorage({ token, accountId, walletProvider })`.

## Approve and Swap in One Signature

`swapWithApproval()` is `swap()` with the approval folded in. On a wallet that supports
[EIP-5792](https://eips.ethereum.org/EIPS/eip-5792) atomic batches it sends the approval and the swap transaction as
**one batch — one signature, all or nothing** — and otherwise falls back to approving first. Completion afterwards is
exactly `swap()`'s (backend submit-tx with the client-side relay fallback). `swap()`, `approve()` and `createIntent()`
are unchanged.

```typescript
const strategy = await sodax.swaps.getApprovalStrategy({ params: createIntentParams, walletProvider });
// 'not-required' | 'atomic-batch' | 'sequential' — label the button before the user clicks

const result = await sodax.swaps.swapWithApproval({ params: createIntentParams, walletProvider });
if (result.ok) {
  console.log(result.value.approvalStrategy, result.value.intentDeliveryInfo.srcTxHash);
}
```

| Strategy | When | Signatures |
| --- | --- | --- |
| `'not-required'` | The allowance already covers `inputAmount`, or the token needs none (native token, chains without allowances, including a Stellar source) | 1 |
| `'atomic-batch'` | EVM spoke source, and the wallet reports EIP-5792 atomic support for that chain | 1 |
| `'sequential'` | Anything else: the Sonic hub, wallets without EIP-5792 | 2 (approve, wait for it to confirm, then swap), or 3 when the token must reset a stale allowance first |

**Which wallets batch.** The wallet provider must implement the optional `getAtomicBatchSupport` / `sendAtomicBatch`
/ `waitForBatch` methods — `EvmWalletProvider` from `@sodax/wallet-sdk-core` does for a connected browser wallet, never
for a private-key account. The wallet then decides per chain: a status of `'supported'` batches immediately, and
`'ready'` means the wallet first asks the user to upgrade the account (MetaMask: an EIP-7702 smart account, same
address, once per chain). Wallets support EIP-5792 on a subset of networks, so expect `'sequential'` on chains your
users' wallets do not cover.

**Not asking for the upgrade.** Pass `allowAccountUpgrade: false` to `getApprovalStrategy` and `swapWithApproval` to
treat a `'ready'` wallet as unable to batch: it approves separately and never sees the upgrade prompt. An account that
is already `'supported'` still batches. The default is `true`. Whether to set it, and whether to remember a user's
answer, is up to your app:

```typescript
import { ACCOUNT_UPGRADE_DECLINED } from '@sodax/sdk';

const result = await sodax.swaps.swapWithApproval({ params, walletProvider });
if (!result.ok && result.error.code === 'USER_REJECTED' && result.error.context?.reason === ACCOUNT_UPGRADE_DECLINED) {
  // The user said no to the smart account, not to the swap: offer the two-signature path.
  await sodax.swaps.swapWithApproval({ params, walletProvider, allowAccountUpgrade: false });
}
```

**The batch.** `[approve(0)?, approve(amount), deposit]`, in that order — the reset leg appears only for a token that
rejects changing a non-zero allowance (see [Raw Approval Transaction](#raw-approval-transaction)). The batch's
transaction hash becomes `intentDeliveryInfo.srcTxHash`, the hash the relay and backend submit-tx track.

**Failures.** If the wallet turns the batch down before signing anything (for example EIP-5792 `5760`, atomicity
not supported), `swapWithApproval` approves separately instead and reports `approvalStrategy: 'sequential'`. Once the
user has seen the batch it is never retried as separate transactions, since that would mean a second round of
prompts or a duplicate of a batch that may still land:

- the user rejects the batch → `USER_REJECTED`; declining the account upgrade (EIP-5792 `5750`) is also
  `USER_REJECTED`, with `context.reason: ACCOUNT_UPGRADE_DECLINED` (`'account-upgrade-declined'`);
- the wallet reports the batch never included or fully reverted (EIP-5792 `400` / `500`) →
  `INTENT_CREATION_FAILED` with `context.reason: 'atomic-batch-failed'`, `context.batchId` and
  `context.statusCode`. Nothing was deposited;
- anything else short of a confirmed deposit receipt (not confirmed within `timeout`, a partial revert, receipts
  that do not identify the deposit) → `TX_VERIFICATION_FAILED` with `context.reason: ATOMIC_BATCH_UNCONFIRMED`
  (`'atomic-batch-unconfirmed'`), `context.batchId` and `context.callCount`. It may have landed, so do not send it
  again — resume it (below);
- on the sequential path, the intent is built unsigned before anything is approved, so params that can never become
  a swap fail with `swap()`'s validation codes and cost the user nothing. An approval that then does not confirm →
  `APPROVE_FAILED` with `context.reason: 'approve-not-confirmed'` and `context.approveTxHash`;
- a failed allowance read → `ALLOWANCE_CHECK_FAILED`.

Every other code is `swap()`'s, including `context.srcTxHash` on post-broadcast failures. Errors from the approval
step carry `context.action: 'swapWithApproval'`; once the path is chosen they also carry `context.approvalStrategy`.

**Resuming an unconfirmed batch.** Call `swapWithApproval` again with the same `params` and wallet, plus
`resumeBatchId: error.context.batchId` and `resumeBatchCallCount: error.context.callCount` (without the count, a
batch the wallet confirmed as one transaction per call stays unconfirmed). It sends nothing: it waits for that batch
again and, once its deposit confirms, relays it client-side and notifies the solver — the original intent is read
back from the hub transaction, so nothing from the first call is needed. While the batch is still pending it returns
the same unconfirmed error, so you can keep calling it; a batch the wallet reports as never included comes back as
`atomic-batch-failed`.

```typescript
import { ATOMIC_BATCH_UNCONFIRMED } from '@sodax/sdk';

const result = await sodax.swaps.swapWithApproval({ params, walletProvider });
if (!result.ok && result.error.context?.reason === ATOMIC_BATCH_UNCONFIRMED) {
  const { batchId, callCount } = result.error.context;
  // Later, e.g. from a "Check again" button — this sends nothing new:
  const resumed = await sodax.swaps.swapWithApproval({
    params,
    walletProvider,
    resumeBatchId: String(batchId),
    resumeBatchCallCount: Number(callCount),
  });
}
```

**The swaps API lane.** When the backend builds the transactions (`sodax.api.swaps.approve` and `createIntent`), the
same policy is exported for your own flow. `resolveApprovalStrategy({ srcChainKey, walletProvider,
allowAccountUpgrade })` says whether a short allowance can ride in the deposit's batch. `sendApprovalBatch({
walletProvider, srcChainKey, txs, timeoutMs, feature })` sends `[resetTx?, approve tx, intent tx]` and returns the
deposit's `txHash` for `/swaps/submit-tx`, with the failures above. A refusal (`isAtomicBatchRefusal(error)`) means
nothing was sent: approve separately, then create the intent again and send that one — the intent tx built before
the approval would spend the approval's wait out of its deadline. Its `onBatchSent` reports the batch id
before the wait — persist it with `txs.length`, because `confirmApprovalBatch` with that id and `callCount` is how to
resume a batch that came back `ATOMIC_BATCH_UNCONFIRMED` instead of sending a second deposit. In React,
`useSwapsApiBroadcastWithApproval` from `@sodax/dapp-kit` does all of this, and hands a refusal back the same way
unless you pass `fallbackOnRefusal: true`.

---

## Estimate Gas for Raw Transactions

```typescript
import { ChainKeys } from '@sodax/sdk';
import type { EstimateGasParams } from '@sodax/sdk';

// Get a raw intent tx first
const createIntentResult = await sodax.swaps.createIntent({
  params: createIntentParams,
  raw: true,
});

if (createIntentResult.ok) {
  const { tx: rawTx } = createIntentResult.value;

  // Estimate gas — provide the chain key and the raw tx
  const gasResult = await sodax.swaps.estimateGas({
    chainKey: ChainKeys.BSC_MAINNET,
    tx: rawTx,
  } satisfies EstimateGasParams<typeof ChainKeys.BSC_MAINNET>);

  if (gasResult.ok) {
    console.log('Estimated gas:', gasResult.value);
  }
}
```

---

## Swap (Recommended)

The `swap` method is the recommended way to perform a complete cross-chain swap. It orchestrates the full lifecycle automatically:

1. Calls `createIntent` to submit the intent transaction on the source spoke chain
2. **Backend attempt** (default, `swaps.useBackendSubmitTx`): hands the broadcast tx to `sodax.api.swaps.submitTx` — which verifies, relays and post-executes server-side — then polls submit-tx status until the intent is `solved`
3. **On any non-success, falls back** to the fully client-side path: verifies the spoke transaction landed on-chain, then for intent-relay spokes submits the original tx and waits for its packet on Sonic. For MPC-relay sources, the client settles the original deposit to Sonic through the source spoke, then calls `postExecution` to notify the solver, triggering it to fill the intent

Both paths return an identical `SwapResponse`. See [Backend 2-step submit](#backend-2-step-submit) for the flag, the fallback conditions and why re-relaying is safe.

`swap` is signed-only (no `raw: true` mode) — use `createIntent` if you need raw transaction data. If you orchestrate the steps yourself instead of calling `swap`, see [Migrate a manual swap to the backend submit-tx flow](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATE_SWAP_TO_SUBMIT_TX.md) — the backend attempt and the fallback are not automatic on that path.

```typescript
import { Sodax, ChainKeys } from '@sodax/sdk';
import type { IEvmWalletProvider, SwapResponse } from '@sodax/sdk';

declare const evmWalletProvider: IEvmWalletProvider;

// `deadline` is an absolute Unix timestamp — getSwapDeadline turns an offset into one
const deadlineResult = await sodax.swaps.getSwapDeadline(300n); // 5 minutes from now
if (!deadlineResult.ok) throw deadlineResult.error;

const swapResult = await sodax.swaps.swap({
  params: {
    inputToken: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
    outputToken: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f',
    inputAmount: 1_000_000_000_000_000n,
    minOutputAmount: 900_000n,
    deadline: deadlineResult.value,
    allowPartialFill: false,
    srcChainKey: ChainKeys.BSC_MAINNET,
    dstChainKey: ChainKeys.ARBITRUM_MAINNET,
    srcAddress: await evmWalletProvider.getWalletAddress(),
    dstAddress: '0x...',
    solver: '0x0000000000000000000000000000000000000000', // optional
    data: '0x',
  },
  walletProvider: evmWalletProvider,
  timeout: 120_000,        // optional — relay timeout in ms (default: DEFAULT_RELAY_TX_TIMEOUT = 120 s)
  skipSimulation: false,   // optional — skip spoke tx simulation (default: false)
  // extras: { partnerFee, apiKey }, // optional per-action overrides — see note below
});

if (!swapResult.ok) {
  // See Error Handling section for how to branch on specific error codes
  console.error('Swap failed:', swapResult.error);
} else {
  const { solverExecutionResponse, intent, intentDeliveryInfo }: SwapResponse = swapResult.value;
  console.log('Solver acknowledged:', solverExecutionResponse.answer); // 'OK'
  console.log('Hub tx hash:', intentDeliveryInfo.dstTxHash);
}
```

The optional `extras` slot carries per-action overrides: `extras.partnerFee` replaces the configured
swap partner fee for this action, and `extras.apiKey` replaces the configured backend API key
(`x-api-key`) for this action's backend submit-tx leg. Both fall back to the `Sodax` config when
omitted — see
[CONFIGURE_SDK.md § API key](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#api-key).
Pass `extras.apiKey` only from server-side code: a key in a browser bundle is public — see [API key good practices](https://docs.sodax.com/developers/how-to/api-key-good-practices).

---

## Create Intent Only

Use `createIntent` when you need raw transaction data or want to control the relay step yourself. For the full lifecycle, prefer `swap`.

### Signed execution

```typescript
const createIntentResult = await sodax.swaps.createIntent({
  params: createIntentParams, // CreateIntentParams<typeof ChainKeys.BSC_MAINNET>
  walletProvider: evmWalletProvider,
  skipSimulation: false, // optional
});

if (createIntentResult.ok) {
  const { tx: spokeTxHash, intent, relayData } = createIntentResult.value;
  console.log('Spoke tx hash:', spokeTxHash);
  console.log('Intent fee amount:', intent.feeAmount);
}
```

### Raw transaction

```typescript
const createIntentResult = await sodax.swaps.createIntent({
  params: createIntentParams,
  raw: true, // walletProvider must be absent
});

if (createIntentResult.ok) {
  const { tx: rawTx, intent, relayData } = createIntentResult.value;
  // rawTx is EvmRawTransaction: { from, to, value, data }
  // Keep the returned relayData for manual settlement. submitIntent is for intent-relay sources only.
  console.log('Raw tx:', rawTx);
}
```

---

## Limit Orders

A limit order is an intent with `deadline = 0n` — it stays active indefinitely until filled at `minOutputAmount` or manually cancelled.

### Create Limit Order (full lifecycle)

```typescript
import type { IEvmWalletProvider } from '@sodax/sdk';

declare const evmWalletProvider: IEvmWalletProvider;

const limitOrderResult = await sodax.swaps.createLimitOrder({
  params: {
    inputToken: '0x...',
    outputToken: '0x...',
    inputAmount: 1_000_000n,
    minOutputAmount: 900_000n,
    // deadline omitted — forced to 0n
    allowPartialFill: false,
    srcChainKey: ChainKeys.BSC_MAINNET,
    dstChainKey: ChainKeys.ARBITRUM_MAINNET,
    srcAddress: '0x...',
    dstAddress: '0x...',
    solver: '0x0000000000000000000000000000000000000000', // optional
    data: '0x',
  },
  walletProvider: evmWalletProvider,
});

if (limitOrderResult.ok) {
  const { intent } = limitOrderResult.value;
  const intentHash = sodax.swaps.getIntentHash(intent);
  console.log('Limit order intent hash:', intentHash);
}
```

### Create Limit Order Intent (intent tx only — no relay/solver notify)

```typescript
// Signed
const result = await sodax.swaps.createLimitOrderIntent({
  params: limitOrderParams,
  walletProvider: evmWalletProvider,
});

// Raw
const rawResult = await sodax.swaps.createLimitOrderIntent({
  params: limitOrderParams,
  raw: true,
});
```

### Cancel Limit Order / Cancel Intent

`cancelLimitOrder` is a domain-specific alias for `cancelIntent`. Both take an object with `srcChainKey` and `intent`.

**Important:** `cancelIntent` takes `{ params: CancelIntentParams<K>, walletProvider }` — not positional arguments. You must supply `srcChainKey` explicitly because `Intent.srcChain` is a bigint relay ID that cannot narrow to a `SpokeChainKey` at the type level.

An intent from an MPC-relay source chain cannot be cancelled: `cancelIntent` confirms the cancel through the intent relay, which an MPC-relay chain does not use, so `createCancelIntent` refuses it before signing. Only its deadline can refund it ([once notified](#the-solver-answer-is-reconciled)), so `createIntent` refuses one with `deadline: 0n`, and with it a limit order from an MPC-relay chain.

A payout to an MPC-relay chain arrives less the relay's release fee where that chain and token charge one (Tron, TON USDT and Zcash do; XRP Ledger, Monad, native TON and Cardano do not, though Cardano releases nothing under 1 ADA), and nothing is released once that fee reaches the amount. So `createIntent` refuses, with `VALIDATION_FAILED` and `context.reason: 'mpc-payout-below-minimum'`, a `minOutputAmount` to an MPC-relay chain at or below `MpcRelayPayoutMinimums`, and an MPC-relay-source `inputAmount` whose post-fee amount, the refund if the intent is cancelled, is at or below it. It also refuses `allowPartialFill` to or from an MPC-relay chain, since each fill or refund would pay out separately.

```typescript
import type { Intent, TxHashPair } from '@sodax/sdk';

// Retrieve the intent by hub-chain tx hash (or use the intent from createIntent/swap response)
const intentResult = await sodax.swaps.getIntent(hubTxHash);
if (!intentResult.ok) {
  console.error('Failed to fetch intent:', intentResult.error);
  return;
}
const intent: Intent = intentResult.value;

// Cancel the intent
const cancelResult = await sodax.swaps.cancelIntent({
  params: {
    srcChainKey: ChainKeys.BSC_MAINNET, // must match intent.srcChain
    intent,
  },
  walletProvider: evmWalletProvider,
  timeout: 60_000, // optional relay timeout (ms)
});

if (cancelResult.ok) {
  const { srcChainTxHash, dstChainTxHash }: TxHashPair = cancelResult.value;
  console.log('Cancel spoke tx:', srcChainTxHash);
  console.log('Cancel hub tx:', dstChainTxHash);
} else {
  console.error('Cancel failed:', cancelResult.error);
}
```

`cancelIntent` relays the cancel the same way `swap()` relays the intent: on Solana it submits the cancel payload alongside the spoke tx (the tx itself carries only the payload hash), and on Bitcoin it relays the signed on-demand payload — no extra input is needed from the caller. On Bitcoin no spoke transaction is broadcast, so `srcChainTxHash` is the relay's derived `od:<hash>` identifier rather than a chain tx hash.

The cancel message is sent from the intent's `srcAddress` by default. When the intent has a [refund address](#refund-address), that address does not own the intent: a signed cancel is sent from the `walletProvider`'s address instead, and is refused before signing unless that wallet owns the intent, even past the deadline (SODAX cancels an expired intent and refunds the refund address). A raw cancel of such an intent must pass the owner as `params.srcAddress`. An explicit `params.srcAddress` must own the intent too, on every chain. In a raw Stacks cancel the raw builder reads `params.srcAddress` as the signer's public key: pass the sender's public key there, and ownership and the hub wallet follow the mainnet address it derives. A Bitcoin intent created in TRADING mode stores the trading address, while the cancel must be signed from the personal wallet — signed cancels read that address from `walletProvider`, so nothing changes for `cancelIntent`. Pass `params.srcAddress` only to override it (required for a raw Bitcoin cancel, see below). On Bitcoin the hub wallet derives from the sender's effective wallet, as the deposit's did: in TRADING mode, the trading wallet of that personal address.

Before anything is read, the sender address must encode on the source chain: `params.srcAddress`, the wallet's address, and, when no `params.srcAddress` is passed, the intent's own source address. Otherwise the cancel is refused with `VALIDATION_FAILED`, `context.action: 'cancelIntent'` and `context.field` set to `'srcAddress'` or `'intent.srcAddress'`. The ownership check then reads the sender's hub wallet from the hub chain, after first reading the sender's trading wallet from Bound Exchange on Bitcoin in TRADING mode. If a read fails, `createCancelIntent` and `cancelIntent` return `LOOKUP_FAILED` with `context.action: 'cancelIntent'`, `context.method` set to `'getUserHubWalletAddress'` or `'getTradingWallet'`, and Bound's HTTP status as `context.status` where there is one. The SDK never concludes from a Bound reply, a 404 included, that the sender has no trading wallet. Retry a `LOOKUP_FAILED` unchanged only on a network error, a timeout or a 5xx status; a 4xx status, or a `cause` that is neither a network error nor a timeout (a missing Bound credential, for example), will not go away on retry. A sender that does not own the intent is refused with `VALIDATION_FAILED` and `context.field: 'srcAddress'`.

> **Error-type note:** `cancelIntent` and `cancelLimitOrder` are typed `Result<TxHashPair, Error | unknown>`, not a narrow `SodaxError<C>` union. Check `isSodaxError(error)` first: the cancel's own failures are `SodaxError`s, and `VALIDATION_FAILED` (a refusal), `LOOKUP_FAILED` (a read failed, see above) and `INTENT_CREATION_FAILED` (building or sending the cancel failed; it also covers some request checks, including an `intent.srcChain` or `intent.dstChain` that is not a relay chain, a `srcChainKey` that does not match `intent.srcChain`, and a Bitcoin TRADING cancel with neither `params.srcAddress` nor a Bitcoin wallet provider) can be relied on. Relay and verification failures after the cancel is sent are passed through as their own errors, so keep a fallback for anything else. The rest of this module (swap, createIntent, postExecution, createLimitOrder, createLimitOrderIntent) uses `SodaxError<SwapErrorCode>` — see [Error Handling](#error-handling).

### Build Cancel Intent (raw or signed — no relay wait)

Use `createCancelIntent` when you need only the cancel transaction (e.g. for gas estimation or manual relay):

```typescript
// Raw cancel tx
const rawCancelResult = await sodax.swaps.createCancelIntent({
  params: { srcChainKey: ChainKeys.BSC_MAINNET, intent },
  raw: true,
});

// Raw Bitcoin cancel in TRADING mode: there is no wallet provider to read the personal address
// from, and the intent stores the trading address, so the personal wallet address is required.
// It must own the intent: its trading wallet's hub wallet is `intent.creator`.
const rawBtcCancelResult = await sodax.swaps.createCancelIntent({
  params: { srcChainKey: ChainKeys.BITCOIN_MAINNET, intent: btcIntent, srcAddress: personalBtcAddress },
  raw: true,
});

if (rawCancelResult.ok) {
  // rawTx is the chain-specific raw transaction (EvmRawTransaction for EVM chains,
  // SolanaRawTransaction for Solana, etc.) — TypeScript narrows it from `srcChainKey`.
  const rawTx = rawCancelResult.value;
}
```

Relaying a cancel tx yourself follows [Submit Intent to Relay API](#submit-intent-to-relay-api), with one difference per chain family. On Solana the spoke tx carries only the payload hash, so pass `data` from `getCancelIntentRelayData(intent)` — the create-intent helpers (`getIntentSubmitTxExtraData`, `reconstructRelayData`) encode a different payload and do not match a cancel tx. On Bitcoin `createCancelIntent` returns the signed on-demand payload JSON rather than a tx hash; submit it under the literal `withdraw` tx hash with the parsed payload as `data`, and poll the derived `od:<hash>` id — `BitcoinSpokeService.getOnDemandRelayIdentity` (`sodax.spoke.bitcoin`) returns all three.

```typescript
const cancelRelayData = sodax.swaps.getCancelIntentRelayData(intent);
if (cancelRelayData.ok) {
  await sodax.swaps.submitIntent({
    action: 'submit',
    params: { chain_id: intent.srcChain.toString(), tx_hash: solanaCancelTxHash, data: cancelRelayData.value },
  });
}
```

---

## Submit Intent to Relay API

For intent-relay sources only. Called automatically by `swap` on its **fallback** path; the backend attempt relays server-side instead. Use this manually if you called `createIntent` separately. If you are orchestrating the steps yourself, try `sodax.api.swaps.submitTx` first and keep this as your fallback — see [Migrate a manual swap to the backend submit-tx flow](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATE_SWAP_TO_SUBMIT_TX.md).

For an MPC-relay source, settle inbound with `sodax.spoke.settle({ chainKey: srcChainKey, tx: spokeTxHash, direction: 'inbound', relayData })`. Keep the original signed transaction's hash and relay data. Once `settle` succeeds, check `dstChainTxHash` with viem's `isHex`, then call `sodax.swaps.postExecution({ intent_tx_hash: dstChainTxHash })`. Check its Result before polling the original source hash. Resume the same settlement on timeout.

```typescript
import type { IntentRelayRequest } from '@sodax/sdk';

const submitPayload = {
  action: 'submit',
  params: {
    chain_id: '0x38.bsc', // intentRelayChainId string for the source chain
    tx_hash: spokeTxHash,
    // data: relayData, // include when srcChain is Solana or Bitcoin
  },
} satisfies IntentRelayRequest<'submit'>;

const submitResult = await sodax.swaps.submitIntent(submitPayload);

if (submitResult.ok) {
  console.log('Relay accepted:', submitResult.value.success);
} else {
  console.error('Relay submission failed:', submitResult.error);
  // IMPORTANT: Store spokeTxHash + submitPayload in local storage and retry.
  // If the user leaves before this succeeds, funds may be stuck until re-submission.
}
```

---

## Get Intent Submit Tx Extra Data

Required only when the source chain is **Solana** or **Bitcoin**. Pass the returned `RelayExtraData` as `data` in `submitIntent` (or `relayTxAndWaitPacket`). On an EVM spoke it is optional: `relayTxAndWaitPacket` uses its payload to pick your packet when several deposits share one source tx.

Those deposits commit only a hash of the relay payload on-chain, so the relayer can correlate a submission only with the exact original bytes. For an intent created by `createIntent` (or `swap` / `createLimitOrderIntent`) the payload returned here is byte-identical to the `relayData` that call returned — raw `createIntent` calldata for a Sonic-hub source, the `[approve, createIntent]` multicall for any spoke source — which makes this the recovery path when that runtime `relayData` is no longer available.

One intent shape cannot be reconstructed this way: a leverage-yield `vaultSwap` / `createVaultIntent` intent with `hubWalletSwap`. Its `srcChain` is the hub while the relayed payload is the spoke multicall sent through `sendMessage`, so passing that `intent` to `getIntentSubmitTxExtraData({ intent })` or `reconstructRelayData` yields raw `createIntent` calldata that will not match. On an EVM spoke, `relayTxAndWaitPacket` then ends in `RELAY_TIMEOUT`. Keep the `relayData` the leverage-yield call returned, or use `sodax.api.leverageYield.getIntentSubmitTxExtraData`.

```typescript
import type { RelayExtraData } from '@sodax/sdk';

// Option 1: derive from hub-chain tx hash
const extraDataResult = await sodax.swaps.getIntentSubmitTxExtraData({
  txHash: '0x9b8c...', // hub-chain tx hash
});

// Option 2: derive from a pre-fetched Intent
const intentResult = await sodax.swaps.getIntent(hubTxHash);
if (intentResult.ok) {
  const extraDataResult2 = await sodax.swaps.getIntentSubmitTxExtraData({
    intent: intentResult.value,
  });

  if (extraDataResult2.ok) {
    const extraData: RelayExtraData = extraDataResult2.value;
    // Use extraData.address and extraData.payload in the relay submit request
  }

  // Option 3: fully offline — same payload, no RPC call, from a fully-populated Intent
  const offlineResult = sodax.swaps.reconstructRelayData(intentResult.value);
}
```

---

## Post Execution to Solver API

Called automatically by `swap` after the relay packet lands on the hub — on its **fallback** path only; the backend attempt post-executes server-side. Use this manually when orchestrating the swap steps yourself; [Migrate a manual swap to the backend submit-tx flow](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATE_SWAP_TO_SUBMIT_TX.md) shows where it belongs in the two-path model.

```typescript
import type { SolverExecutionRequest } from '@sodax/sdk';

const postExecutionResult = await sodax.swaps.postExecution({
  intent_tx_hash: hubTxHash, // hub-chain (Sonic) tx hash where the intent was registered
} satisfies SolverExecutionRequest);

if (postExecutionResult.ok) {
  const { answer, intent_hash } = postExecutionResult.value;
  console.log('Solver answer:', answer);         // 'OK'
  console.log('Intent hash:', intent_hash);
} else {
  console.error('Post execution failed:', postExecutionResult.error);
}
```

---

## Get Intent

Retrieve an `Intent` from the `IntentCreated` event on the hub chain.

```typescript
import type { Intent } from '@sodax/sdk';

const intentResult = await sodax.swaps.getIntent(hubTxHash);
if (intentResult.ok) {
  const intent: Intent = intentResult.value;
  console.log('Intent ID:', intent.intentId);
  console.log('Input amount:', intent.inputAmount);
  // Note: intent.srcChain / intent.dstChain are IntentRelayChainId (bigint),
  // not SpokeChainKey strings — use them only for relay ID comparisons.
}
```

---

## Get Filled Intent

Retrieve the fill state of an intent from the `IntentFilled` event log, emitted when a solver fills an intent on the hub chain.

```typescript
import type { IntentState } from '@sodax/sdk';

const filledIntentResult = await sodax.swaps.getFilledIntent(solverFillTxHash);

if (filledIntentResult.ok) {
  const state: IntentState = filledIntentResult.value;
  console.log('Exists:', state.exists);
  console.log('Remaining input:', state.remainingInput);
  console.log('Received output:', state.receivedOutput);
  console.log('Pending payment:', state.pendingPayment);
} else {
  console.error('No IntentFilled event found in tx:', filledIntentResult.error);
}
```

**`IntentState` fields:**
- `exists` — whether the intent exists on-chain
- `remainingInput` — unfilled input amount
- `receivedOutput` — output tokens received so far
- `pendingPayment` — whether a payment is pending

---

## Get Intent Status

Poll the solver API for the current execution status of an intent. The `intent_tx_hash` must be the hub-chain tx hash where the intent was registered. If the solver returns `NOT_FOUND` or the request fails, the backend's durable intent record is checked for a recorded fill — see [SOLVER_API_ENDPOINTS.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/SOLVER_API_ENDPOINTS.md).

```typescript
import { SolverIntentStatusCode } from '@sodax/sdk';
import type { SolverIntentStatusRequest } from '@sodax/sdk';

const statusResult = await sodax.swaps.getStatus({
  intent_tx_hash: hubTxHash,
} satisfies SolverIntentStatusRequest);

if (statusResult.ok) {
  const { status, fill_tx_hash } = statusResult.value;
  console.log('Status:', status); // SolverIntentStatusCode enum value

  if (status === SolverIntentStatusCode.SOLVED && fill_tx_hash) {
    console.log('Fill tx hash:', fill_tx_hash);
  }
}
```

---

## Get Detailed Status

`getDetailedStatus` answers "what is the status of this swap?" from the **source-chain** tx — the one identifier you always hold. It does not define a new status: it routes to whichever of the two existing sources can answer, and returns that source's payload. The backend record comes back unmodified; the solver's answer is [checked against the durable intent record](#the-solver-answer-is-reconciled) first.

```typescript
const result = await sodax.swaps.getDetailedStatus({
  srcChainKey: ChainKeys.ARBITRUM_MAINNET,
  srcTxHash: swapResponse.intentDeliveryInfo.srcTxHash,
  dstTxHash: swapResponse.intentDeliveryInfo.dstTxHash, // optional, see below
});

if (result.ok) {
  if (result.value.source === 'backend') {
    // `data` is the SubmitTxStatusDataV2 from sodax.api.swaps.getSubmitTxStatus
    console.log(result.value.data.status, result.value.data.userMessage);
  } else {
    // `data` is a SolverIntentStatusResponse, reconciled against the durable intent record
    console.log(result.value.data.status, result.value.dstTxHash);
  }
}
```

`dstTxHash` is the hub tx the swap returned. Pass it when you have it: one source transaction can hold several users' swaps, for example when a bundler sends them together, and the source hash alone can then answer with another user's. Without it, the lookup works from the source hash alone.

`DetailedSwapStatus` is discriminated on `source`, so it narrows on its own — no type guards needed:

```typescript
type DetailedSwapStatus =
  | { source: 'backend'; data: SubmitTxStatusDataV2 }
  | { source: 'solver'; dstTxHash: Hex; data: SolverIntentStatusResponse };
```

A point-in-time read — poll it yourself, or use `@sodax/dapp-kit`'s `useDetailedStatus`.

To show a status without switching on `source`, collapse it with `summarizeSwapStatus` — pure, so it works on any
`DetailedSwapStatus` you hold:

```typescript
import { summarizeSwapStatus } from '@sodax/sdk';

if (result.ok) {
  const { state, hubTxHash, fillTxHash } = summarizeSwapStatus(result.value);
  // state: 'pending' | 'solved' | 'failed'. fillTxHash may be absent even when solved — the backend can
  // confirm a fill from the on-chain journal without one.
}
```

### Why it exists

`sodax.api.swaps.getSubmitTxStatus` cannot answer for every swap, in two different ways.

Sometimes there is **no record**, and it reads 404 — you opted out with `useBackendSubmitTx: false`, or the submit itself never landed. More often the record exists but is **stale**: [backend 2-step submit](#backend-2-step-submit) POSTs the tx *first* and only falls back to the client-side relay once that path stalls, so a fallback-completed swap leaves behind whatever state the backend last reached — `pending`, `relaying`, or a record it abandoned outright. Neither shape reflects what actually happened to the swap.

`sodax.swaps.getStatus` can answer for it, but needs the **hub** tx hash, which the caller may not have. So the caller had to know which path ran and pick an API. This method makes that choice instead:

1. Read the backend record; return it while it is still in play.
2. Otherwise resolve the hub tx hash — the source tx itself for hub-source swaps, the MPC relay deposit record's hub mint for an MPC-relay source, else the delivered relay packet's `dst_tx_hash` — and return the solver's answer, reconciled as described below.

A record the backend **gave up on** (`failed`, or `abandonedAt` set) takes step 2, and on the default path this is the *common* branch rather than an edge case: the record almost always exists, so abandonment — not a 404 — is what usually signals the fallback ran. It never self-heals, so keeping it would report `failed` for a swap the fallback went on to complete. A `success: false` envelope takes step 2 as well — that is the wire contract's "no record found", whatever `data` carries. A transport or server error routes on too, so a transient backend outage does not fail a swap the solver can still report on.

**One failure does not route on: a rejected API key.** The swaps apiguard covers `POST /swaps/*`, so this `GET` does not normally see a 401/403 — unlike the bridge sibling, where the apiguard reads every `/bridge/*` route. Wherever one does arrive, it is a terminal configuration problem rather than a source that had nothing to say. Degrading to the solver would bury it behind a relay or solver error and leave a poller retrying a request only a corrected key can satisfy, so it surfaces directly, with `context.status` set for `isAuthFailure`. The transient key-verification `503` is not this case: it routes on like any other outage.

Both payloads are already documented — the submit-tx record in [SWAPS_API.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/SWAPS_API.md), the solver response under [Get Intent Status](#get-intent-status). Nothing is translated between them, so no field is dropped.

### The solver answer is reconciled

The solver is not the last word on its own intents, so any answer short of `SOLVED` or `FAILED` is checked against the backend's durable intent record (`sodax.api.getIntentByTxHash`):

- **A fill that consumed the remainder reads `SOLVED`**, with that fill's tx as `fill_tx_hash`. The solver keeps intent state in memory, so after a restart it answers `NOT_FOUND` for intents it already filled.
- **A cancel with nothing filled reads `FAILED`.** Expired intents are cancelled on the hub and refunded, and the solver can keep reporting one as in flight (`1` or `2`) long after — a poller would never stop. Do not offer another cancel. A hub cancellation establishes the refund on Sonic; a payout to an MPC-relay source completes only after the corresponding release. From an MPC-relay source, the relay pays that refund only once the cancel's hub tx is notified: call `sodax.spoke.settleHubRelease(hubTxHash, srcChainKey)` with the `txHash` of the record's `intent-cancelled` event.
- **Anything else leaves the solver's answer standing**, including a cancel after a partial fill (it is neither solved nor failed) and a record that cannot be read right now; the next poll asks again.

`getStatus` keeps its narrower check: it reads the record only behind a `NOT_FOUND` or a failed request, and only for a fill — never a cancel.

### When it fails

`LOOKUP_FAILED`, and only that. It means no source could answer — most often the relay has not delivered the packet, so there is no hub tx hash for the solver to be asked about. That is a miss, not a lifecycle step: the method will not invent an early status, and it will not fall back to a stale abandoned record.

If you poll this yourself, branch on `error.context.reason`. It equals `DETAILED_STATUS_NOT_DELIVERED` when the backend answered (a record, or a definitive 404) **and** the relay has no packet for the source tx — whether it answers 404 for a tx it has not indexed, or returns no matching delivered packet. You cannot tell that apart from "still in flight", so bound it with a retry budget. Any other `LOOKUP_FAILED` is a dependency failing right now — relay 5xx or unreachable, malformed response, solver down, or a backend outage that left the relay miss unprovable. Keep retrying those, since retrying is how the read recovers. A rejected key is the exception: `isAuthFailure(error)` is true and no budget applies, because only a corrected key changes the answer — and none would ever be spent, since an unanswered backend leaves the relay miss untagged. `useDetailedStatus` applies exactly this split.

Because it is meant to be polled, each dependency read it makes — the relay packet lookup, the solver status call and
the intent-record check — carries its own budget and gives up rather than hanging. An expiry lands in that second group: it is a dependency
failing right now, so it stays retryable and does not consume a not-delivered budget.

## Get Solved Intent Packet

Poll the relayer until the solver's fill tx has been delivered to the destination chain. Call this after `getStatus` returns `SolverIntentStatusCode.SOLVED`. For a swap to an MPC-relay chain, use `waitForIntentDelivery` instead: it is paid by a release of the fill's hub tx, not a packet.

```typescript
import { Sodax, ChainKeys, SolverIntentStatusCode } from '@sodax/sdk';
import type { PacketData } from '@sodax/sdk';

const statusResult = await sodax.swaps.getStatus({ intent_tx_hash: hubTxHash });

if (statusResult.ok && statusResult.value.status === SolverIntentStatusCode.SOLVED) {
  const { fill_tx_hash } = statusResult.value;

  if (fill_tx_hash) {
    const packetResult = await sodax.swaps.getSolvedIntentPacket({
      chainId: ChainKeys.ARBITRUM_MAINNET, // destination spoke chain key
      fillTxHash: fill_tx_hash,
      timeout: 120_000, // optional, default: 120 s
    });

    if (packetResult.ok) {
      const packet: PacketData = packetResult.value;
      console.log('Dst chain tx hash:', packet.dst_tx_hash);
      console.log('Status:', packet.status);
    } else {
      // packetResult.error is a plain Error from the relay layer (this method does NOT
      // adopt the SodaxError shape). error.message === 'RELAY_TIMEOUT' if the packet
      // didn't arrive in time. Discriminate via RELAY_ERROR_CODES.
      console.error('Packet not delivered:', packetResult.error);
    }
  }
}
```

---

## Get Intent Hash

Compute the keccak256 hash of an intent (its unique ID on the hub chain).

```typescript
import type { Intent, Hex } from '@sodax/sdk';

const intentHash: Hex = sodax.swaps.getIntentHash(intent);
console.log('Intent hash:', intentHash);
```

---

## Error Handling Examples

The full reference is in **[Error Handling](#error-handling)** above. The examples below show the common discrimination patterns end-to-end.

### Handling `swap` / `createLimitOrder` Errors

These methods perform multiple operations in sequence. On failure, `result.error` is a `SodaxError<SwapErrorCode>` — discriminate on `result.error.code`:

```typescript
import { isSodaxError } from '@sodax/sdk';

const swapResult = await sodax.swaps.swap({
  params: createIntentParams,
  walletProvider: evmWalletProvider,
});

if (!swapResult.ok) {
  const error = swapResult.error; // SwapError = SodaxError<SwapErrorCode>

  switch (error.code) {
    case 'USER_REJECTED':
      // User cancelled the wallet prompt. Not a failure — reset the UI, don't show an error.
      break;

    case 'EXECUTION_FAILED':
      // Solver notification failed — the intent may have been created and relayed
      // successfully. Check intent status manually, then retry postExecution.
      console.error('Underlying cause:', error.cause);
      break;

    case 'RELAY_TIMEOUT':
      // Relay didn't confirm within the timeout. Resume settlement with the original hash. Do not call swap again.
      console.error('Underlying cause:', error.cause);
      break;

    case 'TX_SUBMIT_FAILED':
      // CRITICAL: spoke tx landed but relay submission failed.
      // Store spokeTxHash + submitPayload in local storage and retry promptly.
      console.error('Underlying cause:', error.cause);
      break;

    case 'RELAY_FAILED':
      // Other relay failure. error.context.relayCode disambiguates:
      //   'RELAY_POLLING_FAILED' — polling endpoint outage; query the hub directly.
      //   'UNKNOWN'              — forward-compat fallback for new relay error codes.
      break;

    case 'TX_VERIFICATION_FAILED':
      // Spoke tx could not be verified.
      break;

    case 'INTENT_CREATION_FAILED':
      // Spoke deposit / intent creation failed.
      break;

    case 'VALIDATION_FAILED':
      // Precondition failure — human-readable prose in error.message; details in error.context.
      console.error('Bad input:', error.message);
      break;

    case 'EXTERNAL_API_ERROR':
      // Solver returned a typed error. error.context.solverCode is the SolverIntentErrorCode.
      console.error('Solver code:', error.context?.solverCode);
      break;

    case 'UNKNOWN':
      console.error('Unexpected:', error.cause);
      break;
  }
}
```

### Handling `createIntent` Errors

`createIntent` returns `Result<CreateIntentResult, SwapCreateIntentError>`. The narrow union is `'USER_REJECTED' | 'VALIDATION_FAILED' | 'INTENT_CREATION_FAILED' | 'UNKNOWN'`:

```typescript
const createIntentResult = await sodax.swaps.createIntent({
  params: createIntentParams,
  walletProvider: evmWalletProvider,
});

if (!createIntentResult.ok) {
  const error = createIntentResult.error;
  switch (error.code) {
    case 'USER_REJECTED':
      // User cancelled the wallet prompt. Not a failure — reset the UI, don't show an error.
      break;
    case 'VALIDATION_FAILED':
      // Unsupported token / invalid chain key / Bitcoin dust below 546 sats / wallet provider mismatch
      console.error('Validation failed:', error.message);
      break;
    case 'INTENT_CREATION_FAILED':
      // Spoke deposit failed (insufficient balance, network issues, simulation failure).
      console.error('Intent creation failed:', error.cause);
      break;
    case 'UNKNOWN':
      console.error('Unexpected:', error.cause);
      break;
    default:
      // Keeps the switch honest if the union gains a code in a future release.
      console.error('Unhandled createIntent code:', error.code);
  }
}
```

### Solver API Errors

`postExecution` errors are wrapped as `SodaxError<PostExecutionErrorCode>` (`EXECUTION_FAILED | EXTERNAL_API_ERROR | UNKNOWN`). The original `SolverErrorResponse.detail` is preserved on `error.context.solverDetail`:

```typescript
import { SolverIntentErrorCode } from '@sodax/sdk';

const postExecResult = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
if (!postExecResult.ok && postExecResult.error.code === 'EXTERNAL_API_ERROR') {
  const solverCode = postExecResult.error.context?.solverCode as SolverIntentErrorCode | undefined;
  if (solverCode === SolverIntentErrorCode.QUOTE_EXPIRED) {
    // refresh quote and retry
  }
}
```

`getQuote` and `getStatus` **retain the legacy error shape in this release** — they still return `Result<T, SolverErrorResponse>`:

```typescript
import { SolverIntentErrorCode } from '@sodax/sdk';
import type { SolverErrorResponse } from '@sodax/sdk';

const quoteResult = await sodax.swaps.getQuote(quoteRequest);
if (!quoteResult.ok) {
  const solverError = quoteResult.error as SolverErrorResponse;
  console.error('Solver error code:', solverError.detail.code);    // SolverIntentErrorCode
  console.error('Solver error message:', solverError.detail.message);
}
```
