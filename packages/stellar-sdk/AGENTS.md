# packages/stellar-sdk

Private workspace package (`@sodax/stellar-sdk`, never published) holding the slice of `@stellar/stellar-sdk` and `@creit.tech/stellar-wallets-kit` that SODAX uses. The `upstream` field in [`package.json`](package.json) records the versions and commits it was copied from; [`NOTICE`](NOTICE) lists every modification.

**Not part of the public Sodax API.** `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` list it as a dev dependency and inline it at build time: tsup `noExternal` bundles the code and `dts.resolve` inlines the types. Its own runtime dependencies must therefore also be dependencies of each consumer that bundles it.

## Layout

```
src/
├── index.ts, horizon.ts, rpc.ts, xdr.ts   → "@sodax/stellar-sdk"         (the only names consumers may import)
├── wallet.ts                              → "@sodax/stellar-sdk/wallet"  (StellarWalletsKit, allowAllModules)
├── hot-wallet.ts                          → HOT Wallet client, written here instead of installing `@hot-wallet/sdk`
└── vendor/
    ├── stellar-sdk/            Apache-2.0 copy, per-file imports, no barrels
    └── stellar-wallets-kit/    MIT copy, slimmed modules + kit.ts
```

`wallet.d.ts` at the package root exists because tsup's declaration bundler ignores `exports` subpaths.

## Rules

- Add a name to `src/*.ts` before using it from a consumer; never deep-import `vendor/`.
- Copy a missing upstream file from the version in `upstream`, keep per-file `.js` imports, and record the change in `NOTICE`. Mark a deliberate edit inside a vendored file with a `// SODAX:` comment.
- `src/vendor/**` is excluded from Biome so upstream diffs stay readable; `pnpm checkTs` and `pnpm check:knip` still cover it, and knip keeps unused files and exports out.
- Behaviour must match the Stellar SDK SODAX shipped before: [`test/parity.test.ts`](test/parity.test.ts) rebuilds the transactions in [`test/fixtures/stellar-sdk-15.1.0.json`](test/fixtures/stellar-sdk-15.1.0.json) byte for byte. When upgrading upstream, re-run it, and regenerate the fixtures with [`scripts/capture-fixtures.cjs`](scripts/capture-fixtures.cjs) only when an encoding change is intended.

## Commands

```bash
pnpm build        # tsc to dist/, needed before consumers build
pnpm test         # parity tests
pnpm checkTs
pnpm check:knip
```
