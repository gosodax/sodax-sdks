---
"@sodax/sdk": minor
"@sodax/skills": patch
---

Match the swap speed estimate to re-measured swap times. `sodax.swaps.getSwapSpeedTier` now starts from 20s when the received token is a sodaAsset and 40s otherwise (was 15s when either token was one, and 35s otherwise), then adjusts for the source chain: Ethereum adds 35s, XRP adds 15s and Sonic subtracts 10s. The destination chain no longer changes the estimate. Swaps from Ethereum and XRP are now `slow`. Other swaps that receive a token that is not a sodaAsset are `slow`, or `normal` from Sonic, even when the sold token is a sodaAsset.

The source-chain values are exported as `SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS`. `SPEED_TIER_SECONDS.ethereumPenalty` is deprecated: it is still exported but no longer has an effect.
