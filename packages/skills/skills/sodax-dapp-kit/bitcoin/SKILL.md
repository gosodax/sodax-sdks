---
name: sodax-dapp-kit-bitcoin
description: 'Granular skill for native Bitcoin in a React dapp with @sodax/dapp-kit v2 (ChainKeys.BITCOIN_MPC_MAINNET): swap from or to BTC, bridge BTC, use BTC in the money market, connect a Bitcoin wallet, show the spendable balance, hand a swap to the SODAX server so the user can close the page, and finish a pending one. Use when a React dapp task involves BTC or Bitcoin (e.g. "add Bitcoin", "swap BTC to USDC", "receive BTC", "BTC as collateral", "Bitcoin deposit stuck", "refund BTC swap"). Also use when code or a request mentions Radfi or Bound Exchange (useRadfiSession, trading wallet, BITCOIN_MAINNET): that path no longer exists, and this skill replaces it. Covers integration (new code) and migration (v1 Radfi hooks). Links into the parent sodax-dapp-kit knowledge tree.'
license: MIT
metadata:
  version: '0.0.1'
  author: sodax
---

# Bitcoin (dapp-kit granular skill)

The chain key is `ChainKeys.BITCOIN_MPC_MAINNET`. Users pay native BTC from their own address, with no sign-in and no trading wallet.

**There is no trading wallet.** `ChainKeys.BITCOIN_MAINNET`, the `useRadfi*` hooks and Bound Exchange sign-in no longer exist. If the user asks for them by name, say so and use this skill.

## Step 1 — Clarify with user before coding

1. **Which way does the BTC go?** From the user (a deposit) or to the user (a payout). The code differs.
2. **Which action?** Swap, bridge, or money market. Staking, concentrated liquidity and leverage yield do not support Bitcoin as a source yet.
3. **Where does the swap run?** In the browser (the default, Next.js included) → the workflow below. On your server, which holds the API key and only asks the user's wallet to sign → load the `sodax-sdk` skill (integration mode) and follow its `recipes/bitcoin-swaps-api.md` instead.
4. **Did the app use the trading wallet (Bound, formerly Radfi)?** → § Leaving the trading wallet.

## Integration workflow (new v2 code)

1. [`../integration/knowledge/ai-rules.md`](../integration/knowledge/ai-rules.md) — DO / DO NOT (read first).
2. [`../integration/knowledge/features/bitcoin.md`](../integration/knowledge/features/bitcoin.md) — the Bitcoin rules, wallet connection, balance, bridge and money market, limits.
3. [`../integration/knowledge/recipes/bitcoin.md`](../integration/knowledge/recipes/bitcoin.md) — complete code: sign, send, submit and follow a swap from BTC, and swap to BTC. Copy it; do not rewrite the save, send and submit logic.

### Bitcoin-specific anti-patterns

- **Asking for a second payment after an error or a timeout.** The first BTC may still arrive, so the user pays twice. Send and submit the saved swap again.
- **A 5-minute deadline on a swap from BTC.** It expires before the deposit confirms. Use hours.
- **`useSwap` from BTC in a page the user can close.** It returns the hash only after the confirmation. Use the recipe.
- **Offering BTC swaps without checking the token list.** `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` must list BTC.
- **Waiting for Bitcoin in the browser.** Nobody keeps a page open for an hour. Submit the swap with `sodax.api.swaps.submitTx`, and SODAX finishes it.

## Leaving the trading wallet

1. [Migrate to v3](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATION_V2_TO_V3.md#bitcoin-without-a-trading-wallet) — the steps, in order. User funds do not move by themselves, and only v2 can take them out.
2. v1 Radfi hooks → [`../migration-v1-to-v2/knowledge/features/bitcoin.md`](../migration-v1-to-v2/knowledge/features/bitcoin.md).

## Verification

1. `pnpm tsc --noEmit` clean.
2. The signed payment is saved before it is sent, and a reload sends and submits that same swap again.
3. No error path asks for a second payment while a signed payment, a hash or a tracking ID is saved.
4. Every swap from BTC has a 2-hour deadline.
5. No `BITCOIN_MAINNET` and no `useRadfi*` in new code.

## Related granular skills (same family)

- [`../swap/SKILL.md`](../swap/SKILL.md), [`../bridge/SKILL.md`](../bridge/SKILL.md), [`../money-market/SKILL.md`](../money-market/SKILL.md) — the ordinary hooks, for the side that is not Bitcoin.

For multi-feature tasks, load the broad [`sodax-dapp-kit` skill](../SKILL.md).

## Wallet connectivity (different SDK package family)

**Also load the `sodax-wallet-sdk-react` skill (integration mode)** to connect a Bitcoin wallet. Get the provider with `useWalletProvider({ xChainId: ChainKeys.BITCOIN_MPC_MAINNET })`.
