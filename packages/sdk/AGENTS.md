# packages/sdk

Core SODAX SDK. `Sodax` (`src/Sodax.ts`) is the facade, built from the entries handed to it in `chains` and `features`. Must work without React or a wallet package, since backends and bots use it directly.

## Rules

- This is financial code. Never weaken or bypass input validation, guards, amount/decimal handling, address handling or signing boundaries, and cover changes to them with tests.
- Request payload chain keys drive both TypeScript narrowing and spoke selection. Route chain-specific work through `this.spoke`; never construct a chain provider in a feature service.
- Read chain and token config through `ConfigService`; never copy lists. The backend fetch in `initialize()` is disabled under `TODO(config-v2)`, so packaged defaults plus constructor overrides are what runs.
- Inject shared dependencies through the constructor; do not import singletons.
- A method that acts on a chain types it `K extends Keys` and first calls `this.spoke.assertListed(chainKey, …)`: an unlisted chain type is refused before any request, a destination never.
- An instance holds no state that outlives a call: `scripts/instance-state.json` lists every field written after construction.
- Backend request/response types stay JSON-safe: amounts are strings.
- Log through `this.config.logger`.
- Wrap each public user action in `this.config.analytics.trackResult(feature, action, run, data)`, with the work that can fail inside `run`. The `data` builders send only public inputs and on-chain identifiers, keep amounts as `bigint`, and report failure as `{ code: error.code }`.

## Chain And Feature Folders

What one chain family owns sits in `src/chains/<family>/`, what one feature owns in `src/features/<name>/`. The rest is core, which every app loads. `pnpm checkTs` enforces the rules below.

- Each folder gives an `entry.ts`, listed in `src/all.ts`; its `index.ts` is its import path. Core loads no chain or feature folder, a feature no other feature. A core file one folder alone uses moves into it.
- A family folder imports its own files and core, never another family or its library, also not through shared code: take `sleep` and `retry` from their own modules, not `shared-utils.ts`.
- `contract.ts` gives the family's `ChainContract` (`src/shared/chain/ChainContract.ts`): its service, operations, settlement and an answer to every question core asks a chain, `null` where it has none. The entry maps each chain key to it; a key or an answer left out does not compile.
- Outside the chain folders and `src/delivery/`, code names no chain, chain type or chain service and loads no chain library: a feature asks `this.spoke.ask(chainKey)` and `SpokeService` asks `this.chain(chainKey)`. `scripts/chain-naming-exceptions.json` lists the places no question fits yet; it only shrinks.
- `src/delivery/` is what core needs to deliver to each chain type without its folder (`Delivery.ts`). It loads no chain folder, chain library or `buffer`, and a family imports from it instead of keeping a copy. Its bundle has a size budget. Change a codec only with its recorded results and the family's `delivery-parity.test.ts`.

## Errors And Results

Public operations that can fail return `Result<T>` instead of throwing, with a `SodaxError` callers discriminate on `error.feature` and `error.code`. Use `isSodaxError(error)`, not `instanceof`, because bundles can carry separate copies of the class.

- Put operation detail in `error.context`; do not add a code per method.
- Keep per-method error unions narrow where the module already does.
- Attach `cause` whenever a lower-level error exists.

```ts
const sub = await this.subOperation();
if (!sub.ok) return sub;

try {
  // feature operation
} catch (error) {
  return {
    ok: false,
    error: new SodaxError('EXECUTION_FAILED', 'Operation failed', {
      feature: 'moneyMarket',
      cause: error,
      context: { action: 'supply', phase: 'execution' },
    }),
  };
}
```

## Procedures

Whole new feature or service: `add-feature` skill. Token: `add-token`. Chain: `add-chain`. All are in `.claude/skills/`, for example `.claude/skills/add-feature/`.

A `src/` change needs a related page in `docs/` that `scripts/docs-pages-map.json` lists, or Docs Drift fails; JSDoc and `packages/skills` do not count. That map also moves and renames pages on the way to the site, so a link in `README.md` or `docs/` to anything but `installation/nextjs.md` must be an absolute GitHub URL (`pnpm check:doc-links`).

If `pnpm test` reports `Failed to resolve entry for package` but vitest passes on the same file, turbo cached a partial build: run `npx turbo build --force --filter=@sodax/sdk`.

## Backend API URLs

`api.baseURL` is the gateway root (origin plus version prefix) and never contains a service segment: adding one relocates every sibling service. A new service puts its segment in its own route strings, like `BridgeApiService`, and gets no config knob. `basePath` exists only because the data API's mount varies by deployment. Sponsoring deliberately does not inherit the root (`resolveSponsoringApiConfig`). `src/backendApi/defaultApiUrls.test.ts` pins one full URL per service.

## Sponsoring Contract Gate

The sponsoring wire types are hand-authored in `@sodax/types` because OpenAPI cannot express the `hash`/`alreadyActive` correlation. `pnpm check:sponsoring-contract` (repo root) compares them with the backend's spec. It is not in CI: run it when either side of the contract changes and before a release.

- You do not need a running signer, which would hold the real sponsor seed. In the `sodax-backend` repo, `apps/sponsoring-api`'s `test/integration/openapi.spec.ts` builds the document from mocks; write it to a file and pass `--spec <path>`.
- `note:` lines are not drift. Fix real drift in the types and `src/backendApi/sponsoringApiSchemas.ts`, never by loosening the check.
- The route constant stays version-free; `/v1` belongs in the configured `baseURL`, because a local service has no prefix.
