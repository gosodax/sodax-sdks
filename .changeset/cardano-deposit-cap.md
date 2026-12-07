---
'@sodax/sdk': patch
'@sodax/types': minor
---

`CardanoSpokeService.deposit` no longer refuses deposits above 400 ADA. That figure was the sodaADA vault's original total capacity per asset, not a per-deposit limit, and the vault has since been raised; read the free capacity with `sodax.bridge.getBridgeableAmount`. BSC ADA now points at the sodaADA vault, of which it is a member on-chain, and is listed in the BSC money market.
