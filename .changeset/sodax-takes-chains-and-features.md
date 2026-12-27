---
'@sodax/sdk': major
'@sodax/dapp-kit': major
'@sodax/types': major
---

`new Sodax` takes two required options, `chains` and `features`, and an app's bundle holds the chain types and features it lists and no others. Each chain type is imported from `@sodax/sdk/chains/<chain type>` and each feature from `@sodax/sdk/features/<feature>`, with the run-time names that belong to it; `@sodax/sdk` keeps core and every type, and `@sodax/sdk/all` exports both full records. Settings of a chain or a feature move onto its entry with `entry.with(settings)`, and `hub` sets Sonic once. `SodaxProvider` takes the same options in a required `config`, and `@sodax/sdk` is a peer dependency of `@sodax/dapp-kit`. `@sodax/types` no longer exports `SodaxOptions`, `SwapsClientOptions` and `BridgeClientOptions`. The v2 to v3 migration guide gives each step before and after.
