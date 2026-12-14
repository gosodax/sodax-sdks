---
"@sodax/types": patch
"@sodax/swaps-api": patch
"@sodax/skills": patch
---

Swaps API requests take an optional `refundAddress`, and cancel takes an optional `owner`. `SwapsApi.cancelIntent` now sends `owner` instead of dropping it.
