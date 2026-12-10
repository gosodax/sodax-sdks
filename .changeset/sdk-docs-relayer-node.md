---
"@sodax/sdk": patch
"@sodax/skills": patch
"@sodax/wallet-sdk-core": patch
---

Documentation only.

- `MIGRATION.md` gave `https://relay.soniclabs.com`, a host that no longer resolves, as the default `relayerApiEndpoint`. It now points to `DEFAULT_RELAYER_API_ENDPOINT` and `DEFAULT_RELAY_TX_TIMEOUT` in `@sodax/types` instead of typing their values.
- The Next.js installation guide asks for Node.js 22.12 or newer, which matches the `engines` field of every `@sodax` package, instead of Node.js 18. The `@sodax/skills` knowledge for `@sodax/sdk` and `@sodax/wallet-sdk-core` gave Node 20.12 as the minimum and now gives 22.12.
- The `@sodax/sdk` README no longer hand-lists the networks each module supports, which had fallen behind (XRP Ledger, Monad, TON, Zcash and Cardano were missing from swaps). It links the live network, swap token and money market lists instead.
- The `@sodax/wallet-sdk-core` README's list of wallet providers adds XRP Ledger, which the package already ships (`XrpWalletProvider`).
