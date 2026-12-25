---
"@sodax/sdk": minor
"@sodax/skills": patch
---

Match the swap speed estimate to re-measured swap times. `sodax.swaps.getSwapSpeedTier` now starts from 20s when either token is a sodaAsset and 40s otherwise (was 15s and 35s), then adjusts for the source chain: Ethereum adds 35s, XRP adds 15s and Sonic subtracts 10s. The destination chain no longer changes the estimate. Swaps from Ethereum and XRP are now `slow`; swaps from Sonic without a sodaAsset are now `normal`.

The source-chain values are exported as `SPEED_TIER_SOURCE_ADJUSTMENT_SECONDS`. `SPEED_TIER_SECONDS.ethereumPenalty` is deprecated: it is still exported but no longer has an effect.
