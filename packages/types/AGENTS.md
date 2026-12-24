# packages/types

Shared types, chain and token config, backend DTOs and wallet-provider interfaces. The lowest layer: every other package imports it, and it has no dependencies.

## Rules

- Define an equivalent type locally instead of importing a third-party one; consumers must not inherit transitive type dependencies. `src/solana/solana-web3.ts` is such a copy, used by apps that don't install web3.js.
- Keep runtime code minimal: config data and small helpers. Prefer `import type`.
- Every wallet-provider interface extends `WalletAddressProvider` from `common/`.
- Keep `src/chains/chain-info.ts` free of `tokens.ts` imports, at any depth: every app that checks a chain key loads it.
- The package exports only `.` and `./dex`. Do not add per-chain subpaths; re-export through the subdirectory's `index.ts`.
- Never re-case a non-EVM address or identifier: that changes it. EVM addresses must be all-lowercase or valid EIP-55, because one bad checksum fails a whole `multicall` and zeroes every balance in it.
- `CONFIG_VERSION` is derived by `scripts/bump-versions.sh`; never edit it by hand. `scripts/config-version.mjs` mirrors the formula, so change both together.
- `logger` and `analytics` are client-side options on `SodaxOptions`. Keep them out of the backend-fetched config, which would overwrite them.
- A new SDK feature tag goes in `src/shared/features.ts`, which errors and analytics share.
- The build is plain `tsc`, which never deletes stale output. Keep the `rm -rf dist` in `build`, or removed exports end up in `pnpm pack:local` tarballs.

Token: use the `add-token` skill (`.claude/skills/add-token/`). Chain: use `add-chain` (`.claude/skills/add-chain/`). Never wire either by hand.

## Which list grants what

Registering a token does not make it usable everywhere. Confirm the target environment before adding or moving one.

- **Swap, production:** `swapSupportedTokens`. **Swap, staging only:** `stagingSwapSupportedTokens`. A token is in one or the other per chain. `isSwapSupportedToken` accepts both, so callers must target the right environment.
- **Money market:** `moneyMarketHubVaults` in `src/moneyMarket/moneyMarket.ts`. A vault missing from it has no reserve data.
- **Hub vault registry:** `SodaTokens` grants neither swap nor money-market support, but `sonicSupportedTokens` spreads it, so a new vault reaches bridge, partner-fee and recovery at once.
- **RWA:** set `isRwa` on every registered representation of a tokenized stock, ETF or commodity. Chain membership or a symbol pattern is not evidence, and the flag implies no feature support.
- Consumers index some lists by position. If `src/chains/legacy-registry-compat.test.ts` fails, restore the order; edit its fixture only for a deliberate promotion.

Listing a swap token here does not make it fillable. `pnpm check:swap-tokens-oracle` (repo root, manual) compares the production list with the solver oracle. It fails only on EVM drift; non-EVM address formats differ there, so confirm those with the solver team.
