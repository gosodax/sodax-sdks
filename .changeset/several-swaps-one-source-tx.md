---
"@sodax/types": minor
"@sodax/swaps-api": minor
"@sodax/sdk": minor
"@sodax/dapp-kit": minor
"@sodax/skills": patch
---

Follow the caller's own swap or bridge when one EVM source transaction holds several.

- `@sodax/types`, `@sodax/swaps-api`: the submit-tx response and status carry an optional `intentHash`, and `getSubmitTxStatus` accepts it to pick one swap of a source transaction.
- `@sodax/sdk`: swaps and leverage-yield swaps send the `intentHash` the submit returned on their status reads. `bridge.getDetailedStatus` takes the optional `relayData` of the deposit it is for. `relayTxAndWaitPacket` and `spoke.settle` also match the packet's target address, so a wrong `data.address` ends in `RELAY_TIMEOUT`. `relayTxAndWaitPacket` takes an optional `srcAddress`, the depositing account, which picks the packet when `data` is lost, and a resumed unconfirmed batch uses it. A DEX deposit with `dst` reports the recipient's hub wallet, the one it deposits to, as `relayData.address`.
- `@sodax/dapp-kit`: `useSwapsApiSubmitTxStatus` and `useLeverageYieldApiSubmitTxStatus` take `intentHash`, and `useBridgeDetailedStatus` takes `relayData`.
