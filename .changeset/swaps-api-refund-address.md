---
"@sodax/types": patch
"@sodax/swaps-api": patch
"@sodax/skills": patch
---

Swaps API requests take an optional `refundAddress` (quote with `includeTxData`, create intent, allowance check, approve), and `CancelIntentRequestV2` takes an optional `owner`. `SwapsApi.cancelIntent` now sends `owner`; before, it dropped it. Pass the depositor as `owner` to cancel an intent created with a refund address. `CreateLimitOrderParamsV2` excludes `refundAddress`, which the API refuses on limit orders.
