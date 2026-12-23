# packages/pancakeswap-sdk

Private, never published: the concentrated-liquidity helpers `@sodax/sdk` uses from the PancakeSwap SDKs, bundled into its dist. `upstream` in `package.json` records the source versions; `commit` is `null` because upstream's npm releases publish none.

- `@sodax/sdk` lists it as a `workspace:*` devDependency and must declare the runtime dependencies of the code it bundles.
- Add code only when a SODAX package needs it. Port it from the recorded upstream versions, keep their behaviour, and record any intentional difference in `NOTICE`.
- A `test/parity.test.ts` failure is a bug here, not a fixture to update. Fixtures come from upstream through `node scripts/capture-fixtures.mjs <dir with the @pancakeswap packages installed>`, then `pnpm pretty`.
- `@sodax/sdk` ships this package inside one file, where `sideEffects: false` no longer applies: top-level code must be literals and functions, with no calls, enums, spreads or bigint arithmetic. `test/tree-shaking.test.ts` checks it.
