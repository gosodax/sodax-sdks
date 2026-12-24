---
'@sodax/sdk': patch
---

Encode transfers, relay packet targets and addresses with viem instead of the `rlp` package and the `Buffer` polyfill in the code every app loads. Results are byte-identical for valid input, and `rlp` is no longer a dependency of `@sodax/sdk`. `SpokeService.encodeTransfer` now throws on a value that is not `0x`-prefixed hex.
