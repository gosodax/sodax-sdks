# packages/bitcoin-sdk

Private, never published: the Bitcoin address, key and message-signing code that `@sodax/sdk` and `@sodax/wallet-sdk-core` bundle in place of `ecpair`, `bip322-js`, `secp256k1` and `@bitcoinerlab/secp256k1`. `upstream` in `package.json` records the source versions.

- `@sodax/sdk` and `@sodax/wallet-sdk-core` list it as a `workspace:*` devDependency and must declare the runtime dependencies of the code they bundle.
- `bitcoinjs-lib` stays a runtime dependency of both. v2 apps pass its `Psbt` and `Network` values to SODAX and back, and rely on SODAX calling `initEccLib` on the copy they share, so do not bundle it, replace it or move it to version 7 without a major version.
- Import `bitcoinjs-lib` with `await import()` only, or as a type: the whole library costs about 40 KB gzipped. `bitcoinjs-lib/src/networks.js` and `bitcoinjs-lib/src/ecc_lib.js` are small and share the library's state, so those two may be imported statically.
- Unused code must drop out of an app's bundle, also after the published packages ship this package inside one file. At the top level use plain literals, and mark each call `/* @__PURE__ */`; `test/tree-shaking.test.ts` checks it.
- Take `networks` from `src/networks.ts` instead of `bitcoinjs-lib`: using it is what keeps the `initEccLib` call in a bundle.
- Add code only when a SODAX package needs it, keep upstream behaviour, and record any intentional difference in `NOTICE`.
- A `test/parity.test.ts` failure is a bug here, not a fixture to update. Fixtures come from upstream through `scripts/capture-fixtures.mjs`, run against both the versions SODAX v2 shipped and the ones in `upstream`.
- Import `Buffer` from `'buffer'`; never use the global.
