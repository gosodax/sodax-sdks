---
"@sodax/sdk": minor
"@sodax/dapp-kit": patch
---

Let a swap send the refund of a cancelled or expired intent to an address other than the one that makes the deposit, for integrators whose contract deposits on the user's behalf.

- `@sodax/sdk` — `CreateIntentParams` gains an optional `refundAddress`. It becomes the intent's source address, which is where a cancel or expiry refunds. The `srcAddress` still makes the deposit, grants the approval and owns the intent. A refund address must be valid on the source chain (not a zero address, such as the EVM, Tron or XRPL one), and it needs a `deadline`: only the owner can cancel before the deadline, and anyone after it on the hub, where SODAX cancels expired intents. `createIntent` refuses either mistake with `VALIDATION_FAILED` and `context.field: 'refundAddress'`. The readiness check (`isAllowanceValid`) tests the refund address for whether it can receive the whole input amount, and returns the same `VALIDATION_FAILED` error as `createIntent` for an invalid one. Limit orders do not take a refund address (their param type leaves it out), and leverage-yield vault swaps ignore one. Cancelling an intent whose source address does not own it sends the cancel from the wallet provider's address, and refuses before signing unless that wallet owns the intent, even past the deadline: the cancel runs on the owner's hub wallet. A raw cancel of such an intent must pass the owner as `params.srcAddress`. Intents built without a `refundAddress` are unchanged.
- `@sodax/dapp-kit` — `useSwapLifecycle` treats a change of `refundAddress` as a different swap, and `useSwapAllowance` re-checks readiness when it changes.
