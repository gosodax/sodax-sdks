# packages/ton-sdk

Private, never published: the slice of ton-org's `@ton/core`, `@ton/crypto` and `@ton/ton` that SODAX uses, bundled into `sdk`, `wallet-sdk-core` and `wallet-sdk-react`. `upstream` in `package.json` records the source versions and commits.

- Consumers list it as a `workspace:*` devDependency and must declare the runtime dependencies of the code they bundle.
- Add code only when a SODAX package needs it. Copy it from the recorded upstream version, keep its behaviour, and record any intentional difference in `NOTICE`.
- A `test/parity.test.ts` failure is a bug here, not a fixture to update. To add a case, extend `test/fixtures/cases.json` and recapture with `node scripts/capture-fixtures.mjs <dir with the upstream packages installed>`.
- Unused code must drop out of an app's bundle, also after a consumer ships this package inside one file. Run nothing at the top level: no enum, no static field, and only plain literals in constants. `test/tree-shaking.test.ts` checks it.
- The `buffer` package types `subarray` as returning `Uint8Array`; use `subBuffer` (`src/utils/subBuffer.ts`) where a `Buffer` is needed.
