---
'@sodax/sdk': patch
'@sodax/libs': patch
'@sodax/wallet-sdk-core': patch
'@sodax/wallet-sdk-react': patch
---

Apps download less for Sui, Stacks and the chains that share crypto code. The Sui network client loads on the first read from Sui, the bundled Stacks code uses the crypto libraries viem already brings instead of its own older copies and lodash, and the SDKs declare the `@noble/*` and `@scure/*` versions their viem pins, so an app gets one copy. `@exodus/bytes` is no longer a dependency. Results and the public API are unchanged.
