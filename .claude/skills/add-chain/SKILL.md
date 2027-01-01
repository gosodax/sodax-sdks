---
name: add-chain
description: 'Use when integrating a NEW spoke chain into the SODAX SDK. The footprint branches HARD by chain family: an EVM chain is smaller (reuses the shared EvmSpokeService) but still must update hardcoded viem/wagmi maps across sdk + wallet-sdk-core + wallet-sdk-react; a new non-EVM family (Solana / Sui / Stacks / Near / Stellar / Injective-like) is a full cross-package integration with its own SpokeService; an MPC-relay chain (Tron-like) is that plus settlement through the MPC relay instead of the intent relay. Triggers on "add a chain", "integrate <chain>", "support <chain> spoke", "new spoke service", "wallet connect for a new chain". The chain token list is handled by the add-token skill.'
---

# Adding a Chain to the SODAX SDK

> The footprint differs **heavily by chain family**, and the codebase refactors over time (e.g. the
> per-chain `SpokeProvider` was removed — don't add one). **Verify against CURRENT `src/`**, and read a
> recent chain of the SAME family end-to-end as your template. Never assume.

## 0. Required inputs — STOP and ask if any is missing
Confirm with the requester / contract / solver teams first:
- **Chain FAMILY — the first and biggest decision** (it determines the whole footprint).
- Chain key + value, `chainId`, mainnet/testnet, explorer URLs; native wallet/signing model.
- On-chain readiness: spoke contracts + hub assets/vaults deployed; the chain's token list.
- Does the chain SDK need a `@sodax/libs` build workaround? Backend + solver recognition?
- MPC-relay chain: relay chain id + withdraw scheme, relay API endpoint, reserve address, and the solver's release-fee cap per payout token.
**Feature matrix — fill this BEFORE coding; implement ONLY the ✓ features.** Enable a feature only when its contract / backend / data source exists for the chain; if you can't confirm one, **ASK** — don't assume all (adds broken features) or just one (misses support):

| swap | bridge | money market | staking | dex / CL | migration | partner fee | recovery |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ?+evidence | ? | ? | ? | ? | ? | ? | ? |

Each ✓ feature then drives its own touch points (e.g. money-market token wiring, a dapp-kit storage/trustline gate, a backend DTO) — so the per-package work below is **scoped by this matrix**, not all-or-nothing.

| Family | Spoke service | Footprint |
| --- | --- | --- |
| **EVM** | reuses the single shared **`EvmSpokeService`** (`EvmChainKey = ChainKeysByType<'EVM'>`) | **small but NOT config-only** — no new spoke service, yet still the hardcoded viem/wagmi maps across sdk + both wallet packages (see the EVM example) |
| **New non-EVM** (Solana/Sui/Stacks/Near/Stellar/Injective-like) | a **new `<Chain>SpokeService`** | **large** — full cross-package integration |
| **MPC-relay** (Tron-like: no intent-relay lane) | a **new `<Chain>SpokeService`** that also implements `MpcRelaySettlement` | **large** — all of §2, plus §2b |

## Complete coverage — CHECK every package; edit only when required (don't skip, don't over-edit)
A chain *can* reach **every package** — but edit each **only when the family + feature matrix requires it** (`libs` only for a build workaround; `dapp-kit` only for a special gate). Checklist:
- `types` · `libs` (only if build workaround) · `sdk` · `wallet-sdk-core` · `wallet-sdk-react`
- `dapp-kit` — usually nothing (chain-agnostic); only a special-need hook (NEAR storage / Stellar trustline).
- **`packages/skills`** — partner-facing agent docs (how integrators call the SDK), not the feature-introduction path. After the chain is wired, update the skill knowledge that references chains (esp. `sodax-wallet-sdk-react`: config / hooks / imports / checklist), then run `pnpm check:ai`. This does not satisfy Docs Drift.
- **Published docs** — Docs Drift CI requires a related publishable site signal for every package whose `src/` changed. Update `packages/sdk/docs/WALLET_PROVIDERS.md` (and any other mapped feature doc the chain enables) plus the affected package README / `packages/wallet-sdk-react/docs/`. That mapped `packages/sdk/docs/` page also covers `packages/types` — the `types` README passes the gate but does not publish. JSDoc is not enough. A new `packages/sdk/docs/` page must be added to `scripts/docs-pages-map.json` (every mapped src is published) and given a nav entry in `docs/docs.json`, or it is live but absent from the sidebar and search; a page not ready to go live goes on the map's `unpublished` list instead.
- **`packages/assets`** — drop `<chainKey>.png` in `packages/assets/chain/` (filename === the `ChainKeys` value) and, once the chain's token list lands, a `<tokenLogoSlug(symbol)>.png` per token in `packages/assets/token/`. Required, not cosmetic: [`packages/types/src/chains/logo-assets.test.ts`](../../../packages/types/src/chains/logo-assets.test.ts) fails CI for a chain or token with no logo file.
- **apps** — `apps/node/src/<chain>.ts` smoke script; wire the chain into the demo / example apps that surface chains (e.g. `apps/demo`, `apps/wallet-modal-example`) as relevant.

## Per-family quirks — check these 4 dimensions for YOUR non-EVM chain
A new non-EVM chain follows §2; it is **not** a copy of an existing one. Ask which of these apply to it:

| Quirk dimension | Trigger → what to add | Examples |
| --- | --- | --- |
| **Native SDK breaks the bundler** | → a `@sodax/libs/<chain>/…` subpath and/or `alwaysBundle` it in wallet-core `tsdown.config.ts` | Stacks (`stacks/core`+`connect`), Injective (`wallet-strategy`), Near (`near-api-js` bundled) |
| **Special on-chain gate before deposit/MM** | → a dedicated dapp-kit hook | Near (storage: `useRegisterNearStorage`/`useNearStorageCheck`), Stellar (trustline: `useStellarTrustlineCheck`/`useEstablishTrustline`) |
| **Native wallet SDK needs React context** | → a `Provider` in the wallet entry + a `providers/<chain>/` Provider/Hydrator/Actions trio | Solana, Sui (and EVM) |
| **Needs a chain-specific helper** | → an `entities/<chain>/` helper | Stellar (`CustomSorobanServer`), Injective, Solana |

## 1. EVM chain (smaller — but NOT zero-code)
Reuses the shared `EvmSpokeService` (no new spoke service), but you MUST also update the **hardcoded viem-chain maps** — miss them and the chain compiles yet has no runtime route / wallet:
- **types:** chain key (`chain-keys.ts`); `baseChainInfo` (`type: 'EVM'`, `chain-info.ts`) + `spokeChainConfig` (`chains.ts`); tokens (via `add-token`).
- **sdk:** add a `case` to `getEvmViemChain` in `shared/utils/constant-utils.ts` (returns the viem `Chain`).
- **wallet-sdk-core:** add a `case` to `getEvmViemChain` in `wallet-providers/evm/EvmWalletProvider.ts`.
- **wallet-sdk-react:** add the chain to **both** the `chains` array AND the `transports` map in `createWagmiConfig` (`xchains/evm/EvmXService.ts`); add a `<Chain>ChainEntry` in `types/config.ts`.
- **Tests:** add the chain to **`TEST_CHAINS` in `EvmSpokeService.test.ts`** (the shared `describe.each` matrix — without this the chain runs but is NOT test-covered) + `apps/node/src/evm.ts` smoke + `e2e-tests/e2e.test.ts`.

## 2. New non-EVM family (large) — full integration
Template: read a recent same-shape chain end-to-end (`Stacks`, `Near`, `Sui`, …). Touch points:
- **types (deepest layer):**
  - `chains/chain-keys.ts`: chain key (+ a `ChainTypeArr` member for a NEW family).
  - `chains/chain-info.ts`: `baseChainInfo` (`type`, explorer), relay id, chain key type and lists.
  - `chains/chains.ts`: `spokeChainConfig` (addresses / RPC).
  - `<chain>/<chain>.ts` (+ extras, e.g. `near/near-api-js.ts`): chain types, raw tx/receipt types, and the `I<Chain>WalletProvider` interface (extends `WalletAddressProvider`).
  - `wallet/providers.ts`: add `I<Chain>WalletProvider` to the provider union.
  - **`common/common.ts` — the easiest-to-miss for a NEW family:** add a branch to **every** per-family conditional type (`GetChainType`, `GetAddressType`, `GetTokenAddressType`, `GetWalletProviderType`, `TxReturnType`, the estimate-gas return types); `checkTs` enumerates every gap. Estimate-gas has two shapes (decimal string vs structured object) — confirm which your family uses in `common.ts`.
  - `utils/utils.ts`: chain helper fns (`is<Chain>ChainKey`, …); `backend/backendApiV2.ts`: DTO if chain-specific.
  - `tokens.ts` + `swap.ts`/`moneyMarket.ts`: tokens (via `add-token`). Plus chain-type guards.
- **sdk:**
  - **One folder per family, `src/chains/<family>/`:** `<Chain>SpokeService.ts`, the family's helpers and clients, `contract.ts` (its `<chain>Contract`, which `satisfies ChainContract<<Chain>ChainKey>`) and an `index.ts` that lists what the family exports, added to `chains/index.ts`. The contract answers every question core asks a chain (`ChainQuestions` in `shared/chain/ChainContract.ts`): write `null` where the chain has nothing to do, because `checkTs` fails on an answer left out. A family folder imports its own files and `src/shared`, never another family, directly or through shared code that loads one (`shared-utils.ts` does): `checkTs` fails on either. What two families need goes in `src/shared`.
  - **Give the family's entry and list it:** `chains/<family>/entry.ts` exports its `ChainEntry`, built with `chainEntry()` so that it takes `.with(settings)` (a `marker` of `sodax:chain:<chain type>`, and `connect(config)`, which constructs the service and returns it with `contractsFor(<CHAIN>_CHAIN_KEYS, <chain>Contract(service))`), and `src/all.ts` lists it in `chains`. `delivery/index.ts` gets the chain type's `Delivery`. `checkTs` fails until all three have it, and until the service implements every operation of `ChainContract`. Core never imports the entry: only `src/all.ts` does.
  - **State the delivery in `src/delivery/<chain type>.ts`**, for a NEW chain type: how it writes address, recipient and token bytes (`address`), whether a recipient can receive (`checkRecipient`, or `noRecipientCheck`), and its release timing per MPC relay chain (`hubRelease`, `{}` without one). This file is core, so it loads no chain folder, no chain library and no `buffer` (`checkTs` fails on either, and on the bundle budget): write the codec with `@scure/base` and viem, record the chain library's results in `shared/utils/conversion-parity.fixture.json` first, and add a `chains/<family>/delivery-parity.test.ts` that compares the two. The chain folder imports these functions and keeps no copy. A recipient check keeps the requests recorded in `shared/services/spoke/release-recipient-requests.fixture.json`; put a check that tests stub in a module of its own (`delivery/xrp-destination.ts`), because a stub does not reach a call inside the same module. Write a `hubRelease` key as a literal (`tron`), not `[ChainKeys.TRON_MAINNET]`: a computed key is a side effect, and a bundler then keeps the module in an app that does not use it.
  - **In `shared/services/spoke/SpokeService.ts`** only: the type import, the spoke union, the `GetSpokeServiceType` conditional, a `declare public readonly <chain>` field, and its row in `CHAIN_TYPE_OF_SERVICE`. The constructor takes the service from the entry, so it needs no line. The operations reach the chain through its contract, so add no `case` for it.
  - **Name the chain nowhere else.** Features and shared code reach it through `spoke.ask(chainKey)` and never by a guard, chain key, chain type literal or `spoke.<chain>`, and only the family's folder loads its library: `checkTs` fails on either. If the chain needs something no question covers, add the question to `ChainQuestions` so every chain type answers it. `packages/sdk/scripts/chain-naming-exceptions.json` records the places that still name a chain, each with its reason; do not add one for a new chain.
  - `shared/guards.ts` (chain guards), `shared/types/spoke-types.ts` (DepositParams/SendMessage + the chain's `<Chain>RawTransactionReceipt` + a branch in `GetTxReceiptType`).
  - **Generic — NO per-chain edit (verified 0 chain refs):** hub services (`EvmHubProvider`, `EvmAssetManagerService`) and intent-relay (`IntentRelayApiService`) work on the generic spoke abstraction. Don't go hunting for hub/relay edits.
- **wallet-sdk-core:** a `wallet-providers/<chain>/` folder with `types.ts` (config union, `<Chain>Defaults`), `<Chain>WalletProvider.ts`, its test and an `index.ts` barrel, re-exported from `wallet-providers/index.ts`. Rules: `packages/wallet-sdk-core/AGENTS.md`.
- **wallet-sdk-react:** `xchains/<chain>/` XService/XConnector with a `wallets.ts` entry (`<chain>Wallets`), an `index.ts` barrel (the build turns it into a subpath export) and a line in `chainRegistry.ts`; see "Wallet integration" below. Rules: `packages/wallet-sdk-react/AGENTS.md`.
- **dapp-kit** — `@sodax/dapp-kit` is the React-Query hooks layer over `@sodax/sdk`; feature hooks (`useSwap`/`useBridge`/`useStake`/`useSupply`/…) are **chain-agnostic** — they take a `chainKey` + a `walletProvider` and route to the SDK.
  **When to add:** by default **nothing** — a chain that uses the same deposit/swap/MM flow as existing chains works automatically. Add a hook **only** for a step the generic hooks don't cover: an extra on-chain pre-step (NEAR storage `useRegisterNearStorage`; Stellar trustline `useEstablishTrustline`), or chain-type-specific balance logic (`useXBalances`). (`useSpokeProvider` was removed in a refactor — don't reference it; confirm provider hooks in current `src/`.)
- **libs:** a subpath only if the chain SDK needs a build workaround.
- **Tokens:** run the **`add-token`** skill.

## 2b. MPC-relay chain (Tron-like) — §2 plus a different settlement
The hub reaches the chain through the MPC relay, not the intent relay. Template: Tron (`TronSpokeService`, `shared/services/mpcRelay/`). On top of §2:
- **types:** an entry in `MpcRelayChainMap` (`chains/chains.ts`: relay chain id + withdraw scheme), keeping the `RelayChainIdMap` entry (`chains/chain-info.ts`; hub wallet derivation and the intent `srcChain` / `dstChain` still read it); a chain config extending `MpcRelayChainConfig` (`mpcRelayApiEndpoint`, `addresses.reserve`); and a `MpcRelayPayoutMinimums` entry with a floor for every token the chain lists, sized to the solver's fee cap (its JSDoc says why): a missing chain fails the typecheck, a missing token fails the `@sodax/types` tests, and the guarded SDK payout entry points refuse it.
- **sdk:** the spoke service implements `MpcRelaySettlement`, and its `contract.ts` says so with `settlement: { via: 'mpcRelay', relay: service }` (an intent-relay chain has `{ via: 'intentRelay' }`). The chain type's delivery (`src/delivery/<chain type>.ts`) states the chain's release timing under its chain key in `hubRelease`, and `checkTs` fails until it does; the service's hub release methods call `shared/services/mpcRelay/hubRelease.ts`. The MPC leg goes through `SpokeService.settle` / `settleHubRelease` behind an `isMpcRelayChainKey` branch, and a path neither can serve must refuse the chain before signing. Joining `MpcRelayChainMap` flips every such branch (refusals, backend-submit bypass, delivery): run `rg -n isMpcRelayChainKey packages/sdk/src` and check each fits the chain. Status readers use `SpokeService.getMpcRelayDeposit` / `getHubRelease` where intent-relay chains read the delivered packet.
- **Addresses:** encode an address that receives funds with `encodeRecipient`; `encodeAddress` is the identity form (hub wallet derivation, signing). Every chain type states both in its delivery (`src/delivery/<chain type>.ts`): where the chain's release decodes `to` differently, `encodeRecipient` there writes those bytes, and elsewhere it is `encode`.

## 3. Bitcoin — an MPC-relay chain with a PSBT deposit
§2 and §2b apply. What differs: the SDK builds the deposit as a PSBT from the sender's UTXOs, and the wallet only signs it. Use `chains/bitcoin/` as the template for another UTXO chain with memo-mode deposits.

## Wallet integration (two layers — usually the hardest part)
1. **Signer — `@sodax/wallet-sdk-core`:** a `<Chain>WalletProvider` extending `BaseWalletProvider`, implementing `I<Chain>WalletProvider` (sign / broadcast). EVM reuses the shared `EvmWalletProvider`. On an MPC-relay chain, `signMessage` must sign the digest as the chain's `withdrawScheme` expects (Tron: `ITronWalletProvider.signMessage` in `types/src/tron/tron.ts`, `TronWalletProvider.signMessage`).
2. **Connect layer — `@sodax/wallet-sdk-react`:**
   - `xchains/<chain>/`: a `<Chain>XService` + the wallet connector(s). Pick the **connector registration shape** by the new chain's wallet model — per-wallet class (Bitcoin), one parameterized class (Injective/Stacks), or runtime discovery via an aggregator (Stellar/Near); see the `add-wallet-provider` skill's pattern table.
   - `xchains/<chain>/wallets.ts`: the chain type's entry, `<chain>Wallets`, built with `chainWallets()` (a `marker` of `sodax:wallets:<chain>`, `createService`, and as needed `defaultConnectors`, `createWalletProvider`, which builds the wallet-sdk-core provider from the connected service, `createActions`, `discoverConnectors`, `reconnect`), exported from the barrel and listed in `chainRegistry.ts`. Nothing outside the chain's own folders may value-import it or the chain's classes: `pnpm check:app-bundles` fails if another chain type's app holds them; **plus a `<Chain>ChainEntry` in `types/config.ts`** (the wallet config typing — easy to miss).
   - **`Provider` branch — decides the shape:** if the chain's native wallet SDK needs React context (e.g. wagmi=EVM, bundled `useSolanaWallet`=Solana, dapp-kit=Sui) → add a `providers/<chain>/` Provider/Hydrator/Actions trio and name its Provider in the entry, which mounts it. Otherwise just the entry — no trio.
3. **Output:** consumers read the typed provider via `useWalletProvider({ xChainId })` and pass it into SDK / dapp-kit calls; the spoke service uses it to sign.

## 4. Tests — required per chain (not optional)

**A) Create a test beside every new file** (mirror the existing per-chain tests):
- **sdk:** `<Chain>SpokeService.test.ts`; plus a test beside each helper in the family folder (e.g. `chains/bitcoin/btc-utils.test.ts`).
- **wallet-sdk-core:** `<Chain>WalletProvider.test.ts`.
- **wallet-sdk-react:** `<Chain>XService.test.ts` / `<Chain>XConnector.test.ts` (as the chain needs); **`providers/<chain>/<Chain>Hydrator.test.tsx` if it has a `Provider`** (evm/solana/sui each have one).
- **apps/node:** a `src/<chain>.ts` smoke script.

**B) Update the chain-enumerating / chain-aware tests so the new chain is covered and green:**
- **Enumerate chains (must pass):** `sdk/src/e2e-tests/e2e.test.ts`, `types/.../tokens-dedup.test.ts` (tokens via `add-token`), `sdk/.../StakingService.test.ts`, and `apps/node/src/tests/bridge-limits.test.ts` (iterates chains via `test.each`).
- **Cross-chain suite — add the chain where relevant:** `apps/node/src/tests/{mm-cross-chain,raw-spoke-provider,submit-swap-tx,estimate-gas,backend-api,bnusd-migration}.test.ts`.
- **Chain-aware (add a case):** `wallet-sdk-react/src/chainRegistry.test.ts` (new `ChainType`), `sdk/src/shared/guards.test.ts` (if you add a chain-type guard).
- **MPC-relay chain (add a case):** `SpokeService.settle.test.ts`, `MpcRelayApiService.test.ts`, `encode-recipient.test.ts`, `types/src/utils/utils.test.ts`, and the refusal tests (e.g. `StakingService.test.ts`).

**C) Type layer = `checkTs`, not a runtime test.** The `common.ts` conditional-type branches, the `wallet/providers.ts` union, and `spoke-types.ts` have **no `.test` file** — `pnpm checkTs` is their coverage. (dapp-kit special hooks are mostly untested in the repo, so a test there is optional, not required.)

**Full coverage = (A) + (B) + (C) green.** Run the full set (see §5): `pnpm test` does NOT cover sdk e2e or `apps/node`, so also run `pnpm --filter @sodax/sdk test:e2e`, the `apps/node` smoke directly, `pnpm checkTs`, and `pnpm check:ai` if you touched `packages/skills`.

EVM chain: no new per-chain test **files**, but you MUST add the chain to **`TEST_CHAINS` in `EvmSpokeService.test.ts`** (the shared `describe.each` matrix) — otherwise it runs untested. Plus `apps/node/src/evm.ts` + the enumerating tests in (B).

## 5. Preconditions (off-SDK) + Verify
- Spoke contracts + hub assets/vaults deployed on-chain; backend chain config + solver/relayer recognition; RPC endpoints. SDK code only makes the SDK *aware* of the chain.
```bash
pnpm build:packages && pnpm checkTs
pnpm update:api                      # commit the updated public-api.txt files
pnpm test                            # unit — NOTE: excludes apps/node AND sdk e2e-tests
pnpm --filter @sodax/sdk test:e2e    # the e2e you updated is a SEPARATE runner
# apps/node `test` is a no-op → run the chain's smoke directly, e.g. tsx apps/node/src/<chain>.ts
pnpm check:ai                        # required when packages/skills consumer docs changed
pnpm check:ai-dev-files
# Docs Drift: a published doc / package README / packages/<pkg>/docs/ must land with src/ changes
# (or a maintainer applies the docs-not-needed label). JSDoc does not pass the gate.
```
`pnpm test` does NOT cover `e2e-tests` or `apps/node` — run `test:e2e` and the smoke script explicitly.

## Reference
- `references/example-evm-chain.md` — an **EVM** chain (smaller path; the hardcoded viem maps are the whole risk).
- `references/example-stacks-chain.md` — a **non-EVM** family (Stacks; the large full-integration footprint).
