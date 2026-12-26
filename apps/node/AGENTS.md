# apps/node

Node scripts that run `@sodax/sdk` against mainnet, one per chain or feature. Run one with `pnpm <name>` from `package.json`.

- **Real funds.** Every script that takes a key signs and broadcasts on mainnet. Use a dedicated wallet with a small balance. Only `logging.ts`, `test-libs.ts`, `approve-guard-check.ts` and the `*-raw-intent` and `bridge-raw` builders cannot move funds.
- **Keys** go in `apps/node/.env`, named with their chain prefix (`EVM_PRIVATE_KEY`, `SUI_MNEMONICS`). The `process.env` reads in the script are the list of what it needs. Injective uses the EVM key.
- `stellar-sponsor.ts` needs `STELLAR_ACTIVATE_SEED`, the seed of a throwaway account to activate, and `SPONSORING_API_KEY`.
- CI does not typecheck this app and several older scripts no longer compile. For a live check prefer the `tsx` scripts, such as `ton.ts` and `spoke-money-market.ts`.
- `src/tests/*.test.ts` are commented out in full, so their scripts pass without testing anything. Do not add Vitest here.
