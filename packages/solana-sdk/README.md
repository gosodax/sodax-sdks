# @sodax/solana-sdk

Private workspace package, never published. It holds the parts of `@solana/web3.js`, `@solana/spl-token` and Solana's wallet adapter that SODAX uses, and `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` bundle it. If you use those packages you never install or import it.

- `@sodax/solana-sdk`: `PublicKey`, instructions, versioned transactions, token helpers and `createConnection`.
- `@sodax/solana-sdk/wallet`: `Keypair`.
- `@sodax/solana-sdk/react`: `useSolanaWallet`, which connects browser wallets through the Wallet Standard.
- `@sodax/solana-sdk/anchor`: Anchor, in a file that loads on demand.

`createConnection` returns an object with the whole `Connection` API of `@solana/web3.js`. The calls SODAX makes are built in; the first other call loads a bundled copy of web3.js. TypeScript sees web3.js's own types in apps that install it, and a copy of them in apps that don't.

The package runs no code on import, so an app keeps only the parts it uses. `test/tree-shaking.test.ts` checks this by bundling each entry.

`@noble/*` resolves to the exact versions viem pins (the catalog in [`pnpm-workspace.yaml`](https://github.com/gosodax/sodax-sdks/blob/main/pnpm-workspace.yaml)), so an app gets one copy. Their import paths have no `.js` suffix.

Upstream versions and commits are in `package.json` under `upstream`; what changed from upstream is in [NOTICE](https://github.com/gosodax/sodax-sdks/blob/main/packages/solana-sdk/NOTICE). Parity tests compare its output with fixtures captured from the upstream packages. Contributor notes are in [AGENTS.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/solana-sdk/AGENTS.md).
