# @sodax/xrp-sdk

Private workspace package, never published. It holds the XRP Ledger code `@sodax/wallet-sdk-core` needs to sign with a private key, and that package bundles it. If you use `@sodax/wallet-sdk-core` you never install or import it.

- `Wallet`: an ed25519 account that signs messages, `Payment` and `TrustSet` transactions
- `decodeSeed`: reads a family seed
- `hexToBytes`

`@noble/*` resolves to the exact versions viem pins (the catalog in [`pnpm-workspace.yaml`](https://github.com/gosodax/sodax-sdks/blob/main/pnpm-workspace.yaml)), so an app gets one copy. Their import paths have no `.js` suffix.

Upstream versions and commits are in `package.json` under `upstream`; what changed from upstream is in [NOTICE](https://github.com/gosodax/sodax-sdks/blob/main/packages/xrp-sdk/NOTICE). Parity tests compare its output with fixtures captured from the upstream packages. Contributor notes are in [AGENTS.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/xrp-sdk/AGENTS.md).
