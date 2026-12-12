---
"@sodax/sdk": patch
---

Cancel's ownership check no longer reports a failed read as `INTENT_CREATION_FAILED`. When the hub-wallet read fails, or on Bitcoin in TRADING mode the Bound Exchange trading-wallet read, `createCancelIntent` and `cancelIntent` return `LOOKUP_FAILED` with `context.action: 'cancelIntent'`, `context.method` (`'getUserHubWalletAddress'` or `'getTradingWallet'`) and, from Bound, `context.status`. The cancel can be retried as it is. A `params.srcAddress` (or intent source address) that does not encode on the source chain, and a Bitcoin sender with no trading wallet, are refused with `VALIDATION_FAILED` before any read.
