---
---

Internal: shared and feature code in `@sodax/sdk` asks a chain through its contract (approval, confirmation before relay, withdrawal limits, simulation encoding, raw sender) instead of naming chain types, and `pnpm checkTs` fails on a chain named or loaded outside its folder. Nothing an app imports changes.
