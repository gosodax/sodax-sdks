# packages/ton-sdk

Private workspace package (`"private": true`, never published): the subset of ton-org's [`@ton/core`](https://github.com/ton-org/ton-core), [`@ton/crypto`](https://github.com/ton-org/ton-crypto) and [`@ton/ton`](https://github.com/ton-org/ton) that SODAX packages use. The upstream versions and commits it was taken from are in `package.json` under `upstream`.

## How it ships

- `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` list it as a `workspace:*` **devDependency**, bundle it with tsup `noExternal`, and inline its declarations by mapping it to `src/` in `dts.compilerOptions.paths`. A consumer dist must never import `@sodax/ton-sdk`.
- Its runtime dependencies (`@noble/curves`, `@noble/hashes`, `buffer`) must be declared by each consumer that bundles code reaching them.
- Two entries: `.` (addresses, cells, BoC, `contractAddress`) and `./wallet` (ed25519 keys, internal messages, wallet-v4R2 transfers, the toncenter client).

## Rules

- Add code only when a SODAX package needs it. Copy it from the upstream version in `package.json`, keep upstream behaviour, and record any intentional difference in `NOTICE`.
- `test/parity.test.ts` replays `test/fixtures/cases.json` and compares addresses, cell hashes, BoCs, keys, signatures and signed transfers with `test/fixtures/upstream.json`, captured from upstream by `scripts/capture-fixtures.mjs`. A parity failure is a bug here, not a fixture to update. To add a case, add it to `cases.json` and recapture (`node scripts/capture-fixtures.mjs <dir with the upstream packages installed>`).

- Import `Buffer` from `'buffer'`; never use the global. Bundled code runs at import time in browsers that have no `Buffer` polyfill; Biome's `noRestrictedGlobals` and `"types": []` in `tsconfig.json` enforce this.
- The `buffer` package declares `subarray` as returning `Uint8Array`; use `subBuffer` (`src/utils/subBuffer.ts`) where a `Buffer` is needed.

## Commands

```bash
pnpm build && pnpm checkTs && pnpm test && pnpm lint && pnpm check:knip
```
