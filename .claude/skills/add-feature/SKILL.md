---
name: add-feature
description: 'Use when adding a NEW feature/service to the @sodax/sdk core — a new cross-chain DeFi capability or flow with its own <Feature>Service — as opposed to a token (add-token), a chain (add-chain), or a wallet (add-wallet-provider). The feature LOGIC is bespoke: design it from the nearest existing feature service. This skill nails the easy-to-miss cross-cutting WIRING. Triggers on "add a feature", "add a new service", "new SDK flow", "add a <X>Service to the sdk", "wire a feature into Sodax", "expose a new operation in the SDK". The optional React hook layer is packages/dapp-kit.'
---

# Adding a Feature to the SODAX SDK

> A feature's domain logic is **bespoke** — design it by starting from the nearest existing feature
> service (`swaps`, `moneyMarket`, `bridge`, `staking`, `dex`, `leverageYield`, `migration`, `partners`, `recovery`).
> This skill covers the **cross-cutting wiring** that is easy to miss, not the logic. Verify each
> slot against current `src/`.

## Existing feature families — pick the closest as your template

Most "new feature" work is closest to one of the existing services in `packages/sdk/src/features/<feature>/`. Start from the nearest; these are existing domains, **not** separate per-feature workflows.

- **`swaps`** — intent/solver flow: quote → create → cancel → post-execution; backend/solver API; token support from the `@sodax/types` swap list.
- **`bridge`** — vault-backed transfer: hub asset/vault config, bridge limits, deposit/withdraw path.
- **`moneyMarket`** — supply / borrow / repay / withdraw + collateral / liquidation; reserve + user-data services; `math-utils` / formatters; MM token + reserve wiring.
- **`staking`** — SODA stake / unstake / claim; chain support matrix.
- **`dex`** — concentrated-liquidity pool / liquidity / position / reward flows.
- **`leverageYield`** — hub-side ERC-4626 vault loop (supply → borrow → swap → re-supply); reuses the swap domain via an action-shaped vault-swap payload, derives shares to the user's hub wallet, registry in `@sodax/types`. The closest template for a new **vault / hub-only** feature.
- **`migration` · `partners` · `recovery`** — smaller, specialized templates.

> If the task is really "extend an existing feature to a new chain", "add a money-market asset", "add a bridge route", or "add a solver swap token" — that's a feature **update**, not a new service: update the owning module above, don't create a new `<Feature>Service`.

## Where a feature lives

`packages/sdk/src/features/<feature>/` — a self-contained folder, named as the feature is on `sodax`. It imports its own files and core (`src/shared`, `src/errors`, `src/backendApi`, `src/delivery`), never another feature's folder or a chain folder: `checkTs` fails on either. What two features need goes in core. Mirror the nearest sibling:
- `<Feature>Service.ts` — the service class. Constructor dependency injection: take what it needs of `CoreServices` (`{ config, hubProvider, spoke, backendApi }`, in `shared/entities/FeatureEntry.ts`); never import singletons.
- `entry.ts` — the feature's `FeatureEntry<'<feature>'>`, exported under the folder's name: a `marker` of `sodax:feature:<feature>`, the chain types it cannot work without in `requires` (`[]` for most), and `create: core => new <Feature>Service(core)`. A feature that takes settings adds their type to `FeatureSettings` (`shared/entities/FeatureEntry.ts`) and builds the entry with `featureEntry()`, which gives it `.with(settings)`.
- `<Feature>Types.ts` — request/response and public contract types. Keep backend payloads JSON-safe (string amounts).
- `errors.ts` — feature-scoped errors: `createInvariant('<feature>')` plus the feature's error-code types `Extract<>`'d from the shared `SodaxErrorCode` (`src/errors/codes.ts`); add new codes there if the feature needs them.
- `index.ts` — barrel.
- `<Feature>Service.test.ts` — unit tests beside the code.
- sub-services / `math-utils` / helpers as needed (cf. `moneyMarket/`).

## Wiring (the easy-to-miss part)

1. **Entry tables** — core builds an instance from entries and never imports a feature. Add the service to `FeatureServices` (`src/shared/entities/FeatureEntry.ts`), its name to `FEATURE_NAMES` (`src/shared/entities/assemble.ts`) and its entry to `features` in `src/all.ts`; `checkTs` fails until all three have it.
2. **Facade** — `src/Sodax.ts`: a type import of the service, a `public readonly <feature>: <Feature>Service;` field, and `this.<feature> = instance.<feature>;` in the ctor. It constructs nothing itself.
3. **Public surface** — `src/index.ts`: add `export * from './features/<feature>/index.js';` so the feature's public types ship.
4. **First refusal** — a public method that acts on a chain starts with `this.spoke.assertListed(chainKey, <feature>Invariant, { ...ctx, field })`, so an instance that was not given that chain type fails with `VALIDATION_FAILED` before any request. A destination is never refused. The compiler refuses it too: declare the class `<Keys extends SpokeChainKey = SpokeChainKey>`, list it as `<Feature>Service<Keys>` in `FeatureServices`, and type the chain of each such method `K extends Keys`. `src/shared/chain/features.listed.test.ts` fails until every public method that reaches `this.spoke` has a row, and until every method with a refusing row is typed so.
5. **No state** — the service keeps nothing that outlives a call. `checkTs` fails on a field written after construction until `scripts/instance-state.json` lists it, as a cache with a test or as state of a running call.
6. **Chain routing** — never construct chain providers. Route chain-specific work through `this.spoke`: its methods, or `this.spoke.ask(chainKey)` for a question on the chain contract (approval, raw sender). A feature names no chain or chain type; `checkTs` fails on one. Public operations that can fail return `Result<T>` and fail via `SodaxError` — see `packages/sdk/AGENTS.md` → "Service Pattern" and "Errors And Results".

## React hook layer (only if it is a product/UI flow)

If consumers call it from React, add a `packages/dapp-kit/src/hooks/<feature>/` hook (a React-Query wrapper over the service), following the existing per-feature hook dirs (`bridge`, `mm`, `dex`, …) and `dapp-kit/AGENTS.md`. Node/backend consumers use the SDK service directly — not every feature needs a hook.

## Tests & docs
- `<Feature>Service.test.ts` for core flows, invariants, and edge cases; add an `e2e-tests/` entry if the flow is cross-chain.
- **Docs Drift CI** fails the PR unless a *related* publishable site doc changed (JSDoc is not enough). Update the matching file in `packages/sdk/docs/` that is listed in `scripts/docs-pages-map.json` (e.g. `SWAPS.md`). A brand-new page must be added to that map's `mirrored` list — every mapped src is published — and given a nav entry in `docs/docs.json`, or it is live but absent from the sidebar and search; a page not ready to go live goes on the map's `unpublished` list instead. An unrelated mapped file (for example `packages/skills/README.md`) does not satisfy an SDK source change.
- **Write the doc to the `.claude/skills/write-docs/` rules:** state the goal and sequence, link to types and source rather than restating them, and link to a runnable file instead of pasting long code.
- **`packages/skills` is separate** — it teaches *partner* agents how to call the public API, not how we add the feature. After the feature is wired, update the consumer skills so integrators' agents can use it, then run `pnpm check:ai`. That does not satisfy Docs Drift.

## Verify
- `pnpm build:packages && pnpm update:api`, and commit the updated `public-api.txt`: its diff is the feature's public surface.
- `cd packages/sdk && pnpm test && pnpm checkTs` (and `pnpm test:e2e` if you added a cross-chain e2e).
- Confirm the entry in `src/all.ts`, the facade field in `src/Sodax.ts` and the barrel export in `src/index.ts` — a feature that compiles but is not wired into the facade is unreachable.
