# @sodax/ton-sdk

Private workspace package, never published. It holds the parts of ton-org's `@ton/core`, `@ton/crypto` and `@ton/ton` that SODAX uses, and `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` bundle it. If you use those packages you never install or import it.

- `@sodax/ton-sdk`: `Address`, `Cell` and its read cursor `Slice`, `beginCell`, BoC parse and serialize, `contractAddress`.
- `@sodax/ton-sdk/wallet`: ed25519 keys and signing, internal messages and `SendMode`, wallet-v4R2 transfers, and a toncenter v2 client.

Nothing runs when it loads, so an app carries only the parts it uses, also after a published package ships it inside one file. `test/tree-shaking.test.ts` checks this.

It imports `Buffer` from the `buffer` package instead of reading a global, so the packages that bundle it load in browsers without a `Buffer` polyfill. Lint, its typecheck and the consumers' build fail on a global read.

`@noble/*` resolves to the exact versions viem pins (the catalog in [`pnpm-workspace.yaml`](https://github.com/gosodax/sodax-sdks/blob/main/pnpm-workspace.yaml)), so an app gets one copy. Their import paths have no `.js` suffix.

Upstream versions and commits are in `package.json` under `upstream`; what changed from upstream is in [NOTICE](https://github.com/gosodax/sodax-sdks/blob/main/packages/ton-sdk/NOTICE). Parity tests compare its output byte for byte with fixtures captured from the upstream packages. Contributor notes are in [AGENTS.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/ton-sdk/AGENTS.md).
