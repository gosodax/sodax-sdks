# apps/demo

Vite and React app with one page per `@sodax/sdk` feature, for manual checks and as the example partners copy. Pages, env vars and the logging harness are in the [README](README.md). No product logic here: reusable code belongs in `@sodax/dapp-kit`.

A `VITE_` variable, or a name added to `BROWSER_ENV_KEYS`, is public in the bundle. Never put a credential in either.

## Dev wallet

A local signer lets agents and Playwright run wallet flows with no browser extension. Rules for its key and spending:

- The developer, never an agent, writes `SODAX_DEV_WALLET_PRIVATE_KEY=0x…` to `~/.config/sodax/dev-wallet.env` with `chmod 600`. Never read, print, paste or export the key. Read `~/.config/sodax/dev-wallet-audit.jsonl` to see what was signed.
- `pnpm e2e` uses a throwaway key and sends nothing. Run `pnpm e2e:spend`, which swaps real funds, only when the user asks for a run that moves funds.
- By hand: `pnpm dev-wallet --ephemeral` in one terminal, `VITE_SODAX_DEV_WALLET=1 pnpm dev` in another, then connect "SODAX Dev Wallet". The signer caps native value per chain but not token amounts, so the wallet holds little. It answers error `4001` when it refuses and `4902` for a chain outside its list. Settings: the `SODAX_DEV_WALLET_*` reads in `scripts/dev-wallet/`.
