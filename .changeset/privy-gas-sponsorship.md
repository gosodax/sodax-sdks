---
"@sodax/wallet-sdk-react": minor
"@sodax/wallet-sdk-core": patch
"@sodax/dapp-kit": patch
---

Add `sponsorGas` to `privy()`: the chains where the app pays gas for the Privy wallet's sends. `true` covers every chain in `PRIVY_SPONSORABLE_CHAIN_KEYS`. On sponsored chains swap and bridge send approve and deposit separately. Errors reach the app in the `cause` chain as `PrivySponsoredTransactionError` or `IndeterminateOutcomeError`; `@sodax/wallet-sdk-react/privy` now exports `PrivySponsoredTransactionError` and `PRIVY_SPONSORABLE_CHAIN_KEYS`. `wallet-sdk-core`: a send's unknown outcome reaches the SDK as `IndeterminateOutcomeError` even when viem wraps it. `dapp-kit`: mutation retries are refused when the error's `cause` chain holds an unknown outcome.
