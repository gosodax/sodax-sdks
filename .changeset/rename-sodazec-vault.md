---
'@sodax/types': minor
---

**Breaking:** `SodaTokens.sodaZECv2` is renamed to `SodaTokens.sodaZEC` (vault `0xf54339…`, the money market's ZEC reserve). The old `sodaZEC` entry for the retired vault `0xf4af…` is removed. NEAR ZEC now points at the `sodaZEC` vault and is listed in the NEAR money market, matching its on-chain vault membership. Solana ZEC is not a vault member and no longer points at the retired vault.
