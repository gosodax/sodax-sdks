# packages/xrp-sdk

Private, never published: the XRP Ledger account and transaction-signing code that `@sodax/wallet-sdk-core` bundles in place of `xrpl` and `ripple-keypairs`. `upstream` in `package.json` records the source versions.

- `@sodax/wallet-sdk-core` lists it as a `workspace:*` devDependency and must declare the runtime dependencies of the code it bundles.
- It signs only `Payment` and `TrustSet`. To sign another type, add its code to `TRANSACTION_TYPES`, its fields to `FIELDS` and its checks to `validate.ts`, all from upstream, and capture fixtures for it.
- Where `xrpl` 6 refuses a transaction that `xrpl` 4, the version SODAX v2 shipped, signs, keep signing it. Record any intentional difference in `NOTICE`.
- A `test/parity.test.ts` failure is a bug here, not a fixture to update. Fixtures come from upstream through `scripts/capture-fixtures.mjs`, run against both the versions SODAX v2 shipped and the ones in `upstream`.
- Unused code must drop out of an app's bundle, also after `@sodax/wallet-sdk-core` ships this package inside one file. At the top level use plain literals, and mark each call `/* @__PURE__ */`; `test/tree-shaking.test.ts` checks it.
- Never put a secret in an error message.
