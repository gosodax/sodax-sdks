# packages/stellar-sdk

Private, never published: the slice of `@stellar/stellar-sdk` and `@creit.tech/stellar-wallets-kit` that SODAX uses, inlined into `sdk`, `wallet-sdk-core` and `wallet-sdk-react`. `upstream` in `package.json` records the source versions and commits.

- Consumers must declare the runtime dependencies of the code they bundle, and need this package built first.
- Consumers import only names exported from `src/*.ts`, never `src/vendor/`. Add a name there before using it.
- Copy a missing file from the recorded upstream version with per-file `.js` imports, record it in `NOTICE`, and mark a deliberate edit inside a vendored file with a `// SODAX:` comment.
- `src/hot-wallet.ts` is our own HOT Wallet client: `@hot-wallet/sdk` declares no license and installs `@solana/web3.js`. Exchange messages only with the origins it lists.
- `src/vendor/**` is outside Biome so upstream diffs stay readable. Do not reformat it.
- `test/parity.test.ts` rebuilds transactions byte for byte. Regenerate its fixtures with `scripts/capture-fixtures.cjs` only when an encoding change is intended.
- Keep one `<subpath>.d.ts` per `exports` subpath at the package root: tsup's declaration bundler ignores `exports`.
- Importing the package must cost nothing until something is used. `pnpm build` marks static fields, top-level constants and enums as pure (`scripts/annotate-pure.mjs`); a top-level statement that only has a side effect, such as `MAP.set(…)`, still needs a `// SODAX:` edit. `test/tree-shaking.test.ts` fails otherwise.
- Import `Horizon`, `rpc` and `xdr` as `import * as rpc from '@sodax/stellar-sdk/rpc'`. A namespace re-exported from `src/index.ts` would be bundled whole.
- Extend `rpc.BaseServer`, not `rpc.Server`, in a class that has its own `sendTransaction`.
