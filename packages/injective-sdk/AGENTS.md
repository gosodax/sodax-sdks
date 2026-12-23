# packages/injective-sdk

Private, never published: the slice of Injective's injective-ts that SODAX uses, bundled into `sdk`, `wallet-sdk-core` and `wallet-sdk-react`. `upstream` in `package.json` records the source version and commit.

- Consumers list it as a `workspace:*` devDependency and must declare the runtime dependencies of the code they bundle.
- Add code only when a SODAX package needs it. Copy it from the recorded upstream version, keep its behaviour, and record any intentional difference in `NOTICE`.
- `src/proto/` is generated. Change and rerun `node scripts/generate-protos.mjs <dir containing the @injectivelabs proto packages>`, then `pnpm pretty`; never edit the output.
- A `test/parity.test.ts` failure is a bug here, not a fixture to update. Fixtures come from upstream through `node scripts/capture-fixtures.mjs <dir>`, with the packages installed outside the repo.
- Module top level must have no side effects a bundler has to keep: no TypeScript enums, no `Wallet.X` lookups in module-level tables, and unavoidable calls marked `/* @__PURE__ */`. `test/tree-shaking.test.ts` checks it.
