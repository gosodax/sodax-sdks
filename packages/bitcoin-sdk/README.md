# @sodax/bitcoin-sdk

Private workspace package, never published. It holds the Bitcoin code `@sodax/sdk` and `@sodax/wallet-sdk-core` need as soon as they load or for every wallet, and those packages bundle it. If you use them you never install or import it.

- `KeyPair`, with the interface of `ecpair` 2
- `p2pkh`, `p2sh`, `p2wpkh`, `p2tr`, `decodeBech32Address` and `decodeBase58CheckAddress`
- `signBip322Message`, `signEcdsa` and `signEcdsaRecoverable`
- `networks`, the networks of `bitcoinjs-lib`; using them also sets up its curve library
- `ecc`, the curve operations `bitcoinjs-lib` asks `initEccLib` for

Transactions and PSBTs still come from `bitcoinjs-lib`, which SODAX loads the first time it builds or signs one.

`@noble/*` resolves to the exact versions viem pins (the catalog in [`pnpm-workspace.yaml`](https://github.com/gosodax/sodax-sdks/blob/main/pnpm-workspace.yaml)), so an app gets one copy. Their import paths have no `.js` suffix.

Upstream versions and commits are in `package.json` under `upstream`; what changed from upstream is in [NOTICE](https://github.com/gosodax/sodax-sdks/blob/main/packages/bitcoin-sdk/NOTICE). Parity tests compare its output with fixtures captured from the upstream packages. Contributor notes are in [AGENTS.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/bitcoin-sdk/AGENTS.md).
