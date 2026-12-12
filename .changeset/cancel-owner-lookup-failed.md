---
"@sodax/sdk": patch
---

Cancel (`createCancelIntent`, `cancelIntent`, `cancelLimitOrder`) reports its ownership-check failures with codes that say what went wrong. Types are unchanged; error codes change at runtime:

- A failed read in the ownership check, the hub-wallet read or on Bitcoin in TRADING mode the Bound Exchange trading-wallet read, is `LOOKUP_FAILED` (was `INTENT_CREATION_FAILED` in 2.5.0-rc.3) with `context.action: 'cancelIntent'`, `context.method` (`'getUserHubWalletAddress'` or `'getTradingWallet'`) and Bound's HTTP status as `context.status` where there is one. Every Bound failure counts, a 404 included. Retry unchanged only on a network error, a timeout or a 5xx status.
- A sender address that does not encode on the source chain (`params.srcAddress`, the wallet's address, or, when no `params.srcAddress` is passed, the intent's own source address) is refused with `VALIDATION_FAILED` and `context.field: 'srcAddress'` or `'intent.srcAddress'` before anything is read (was `INTENT_CREATION_FAILED` in 2.5.0-rc.3; 2.4.0 did not check the sender address, and reported an intent source address that did not decode as `INTENT_CREATION_FAILED`).
