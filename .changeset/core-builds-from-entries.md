---
'@sodax/sdk': patch
---

Keep each feature in its own folder beside the chain folders, and build an instance from chain and feature entries in the code every app loads. `new Sodax(options)` still has every chain type and feature, and feature methods answer as before. A `SpokeService` constructed by hand now serves the hub chain only, and a failed Stellar recipient read in `moneyMarket.isAllowanceValid` carries a plain `Error` as its `cause`.
