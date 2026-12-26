# apps/demo

Vite and React app with one page per `@sodax/sdk` feature, for manual checks and as the example partners copy. Pages, env vars and the logging harness are in the [README](README.md). No product logic here: reusable code belongs in `@sodax/dapp-kit`.

## Dev wallet

A local signer lets agents and Playwright run wallet flows with no browser extension. Rules for its key and spending:

- The developer, never an agent, writes `SODAX_DEV_WALLET_PRIVATE_KEY=0x…` to `~/.config/sodax/dev-wallet.env` with `chmod 600`. Never read, print, paste or export the key. Read `~/.config/sodax/dev-wallet-audit.jsonl` to see what was signed.
- `pnpm e2e` uses a throwaway key and sends nothing. Run `pnpm e2e:spend`, which swaps real funds, only when the user asks for a run that moves funds.
- By hand: `pnpm dev-wallet --ephemeral` in one terminal, `VITE_SODAX_DEV_WALLET=1 pnpm dev` in another, then connect "SODAX Dev Wallet". The signer caps native value per chain but not token amounts, so the wallet holds little. It answers error `4001` when it refuses and `4902` for a chain outside its list. Settings: the `SODAX_DEV_WALLET_*` reads in `scripts/dev-wallet/`.

## Swaps, bridges and approvals

- One button drives a swap: `useSwapLifecycle`'s `next()`. Bridge and leverage-yield deposits use `useBridgeWithApproval` and `useLeverageYieldVaultSwapWithApproval`. Do not add separate approve, trustline or storage buttons.
- An `unconfirmed` batch may still land, so never send it again. "Check the batch again" waits for the one the wallet holds, and only the user's "start over" releases it. `lib/heldBatch.ts` tells a held batch from a plain failure.
- `pages/swaps-api` calls `@sodax/swaps-api` directly on purpose; lint rejects the dapp-kit `useSwapsApi*` hooks there. Build its client only with `useSwapsApiClient()`: a client with another base URL submits to one deployment while the status panel polls another. Keep the `demo` prefix on its query keys, and `retryUnlessSwapsApiAuthFailure` for retries.
- An API base URL is the gateway root plus version, never a service path such as `/be`. Adding one moves every sibling service.
- `useBalances` reads the chain in `chainKey`, not the token's own, and a mismatch reads as `0n`. Derive the token from the chain during render, so both change in one update.

## Fees and positions

- Fees are entered as a percent and sent as whole basis points; a fractional one throws.
- Quote a vault with `useLeverageYieldQuote`, the gross amount and the same `partnerFee` as the deposit. `useQuote` deducts the swap fee instead, and lint rejects it on that page.
- Leverage shares (`lsoda*`) sit in the wallet from `getUserHubWalletAddress`, on Sonic too. Reading the user's own address shows zero. They leave through the withdraw tab, not Recovery.
- Partner fee claim: never swap a fee token into itself. To cancel a stuck claim use `usePartnerCancelIntent`; `SwapService.cancelIntent` reverts there.

## Stellar destinations

- Use `useStellarGate`; lint rejects the bare trustline hooks. Pass the connected destination wallet as `address`, and the amount in the destination token's decimals (`rescaleTokenAmount`).
- An amount that rounds to `0n` leaves the gate unresolved with nothing on screen. Reject it earlier with a minimum-amount message.
- Put `blocksAction` on the confirm button, never on the button that opens the dialog, or the gate deadlocks. Show `checkFailed` with a `retry()` button.
- A 401 from sponsoring means `VITE_SPONSORING_API_KEY` is missing. The partner key is rejected there.

## UI and env

- Write the phone class first and restore desktop with `sm:`. In `ui/*`, add only classes no call site overrides or `max-sm:` ones: tailwind-merge keeps a base `sm:` class beside an override.
- Regenerating `ui/dialog.tsx`, `ui/sheet.tsx` or `ui/tooltip.tsx` loses the Privy guard and tap support; a test fails on the first. Any overlay that can open Privy needs `isInPrivyDialog`.
- A `VITE_` variable, or a name added to `BROWSER_ENV_KEYS`, is public in the bundle. Never put a credential in either.
