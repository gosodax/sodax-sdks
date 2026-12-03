---
"@sodax/wallet-sdk-core": patch
"@sodax/wallet-sdk-react": patch
"@sodax/sdk": minor
---

NEAR: `NearWalletProvider.signAndSubmitTxn` now returns a transaction hash only once the NEAR RPC knows the transaction, on both the private-key and browser-wallet paths. A hash the wallet reports but the network never sees is rejected with a new `NearTxNotConfirmedError` that names the wallet and keeps the hash on `txHash`. The browser-wallet config takes an optional `rpcUrl` for that check (wallet-sdk-react passes its configured NEAR RPC).

`sodax.spoke.waitForTxReceipt` on NEAR now returns `status: 'not_found'` when the RPC keeps answering `UNKNOWN_TRANSACTION` past a 30-second grace window, and keeps `status: 'timeout'` for a slow or unreachable RPC. `TxStatus` gains `'not_found'` (an exhaustive `switch` over a receipt status needs the new case), and `sodax.spoke.verifyTxHash` fails with `TRANSACTION_NOT_FOUND` for it instead of `TRANSACTION_VERIFICATION_FAILED`.
