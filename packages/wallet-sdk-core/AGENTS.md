# packages/wallet-sdk-core

Wallet providers that sign and broadcast, one folder per chain family under `src/wallet-providers/`. Each takes either a private key (scripts, tests) or a browser wallet, and must work without React.

- Extend `BaseWalletProvider<TDefaults>` and call `super(walletConfig.defaults)`. Per-call options merge over defaults shallowly: a nested object replaces the default wholesale.
- The config discriminant differs per provider: most discriminate by field presence, Bitcoin and Stellar by an uppercase `type`. Read the chain's `types.ts` before constructing or extending one.
- Name configs `PrivateKey<Chain>WalletConfig` and `BrowserExtension<Chain>WalletConfig`. When the credential is not a plain private key, use a descriptive name with a nested object, as `SecretInjectiveWalletConfig` does.
- Test every constructor variant and the defaults merge. Add behaviour tests when changing signing or broadcasting.
- `biome.json` relaxes several root rules. That is tech debt: fix `any`, non-null assertions, useless `else` and unused parameters in code you touch instead of relying on it.

New chain: use the `add-chain` skill (`.claude/skills/add-chain/`); a provider is one slice of it. New signing mode or wallet for an existing chain: use `add-wallet-provider` (`.claude/skills/add-wallet-provider/`).
