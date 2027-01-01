---
title: "@sodax/sdk"
icon: cup-straw
generatedFrom: packages/sdk/README.md
---

## Get started

### Installation

```bash
# Using npm
npm install @sodax/sdk

# Using yarn
yarn add @sodax/sdk

# Using pnpm
pnpm add @sodax/sdk
```

In the browser, SODAX code reads no Node-only globals: chain-specific code imports `Buffer` from the [`buffer`](https://www.npmjs.com/package/buffer) package, and the encoding code that every app loads uses viem and the standard `TextDecoder` instead. Some dependencies (for example `bitcoinjs-lib`, which loads the first time a Bitcoin transaction is built) still expect a global `Buffer` when they load, so keep a Node polyfill in your bundler, such as `vite-plugin-node-polyfills` for Vite.

The Sui network client and `bitcoinjs-lib` load with an `import()` the first time the SDK needs them, so a bundler that splits code keeps them out of what your app loads at start. A file that fails to load shows up as the error of that call.

A `Sodax` instance includes every feature and chain. If your app imports only a helper, type or constant such as `ChainKeys`, bundlers leave out SODAX's Bitcoin code, which comes with `BitcoinSpokeService`, its Stellar code, and the concentrated-liquidity code, which comes with `ClService`.

### Example: accept deposits from any chain

Your app takes one asset on one network; your users pay with what they already hold on another. One intent swaps and delivers it: here USDT on Arbitrum in, USDC on Base out, to the address your app credits. The pair is two chain keys and two token symbols, so any other EVM source chain works the same way. A non-EVM source needs that chain's wallet provider and may need extra steps first, such as a Stellar trustline.

The runnable script, with the quote, deadline and settlement steps, is [`apps/node/src/any-chain-deposit.ts`](https://github.com/gosodax/sodax-sdks/blob/main/apps/node/src/any-chain-deposit.ts). The core of it:

```typescript
const params: CreateIntentParams<typeof USER_CHAIN> = {
  inputToken, // USDT on Arbitrum
  outputToken, // USDC on Base
  inputAmount,
  minOutputAmount: (quote.value.quoted_amount * (BPS - SLIPPAGE_BPS)) / BPS,
  deadline: deadline.value,
  allowPartialFill: false,
  srcChainKey: USER_CHAIN,
  dstChainKey: APP_CHAIN,
  srcAddress: await wallet.getWalletAddress(),
  dstAddress: depositRecipient, // whoever gets credited
  data: '0x',
};

const result = await sodax.swaps.swapWithApproval({ params, walletProvider: wallet });
if (!result.ok) throw new Error(`Deposit failed: ${result.error.code}`);
```

- **`dstAddress` is whoever gets credited.** Use the user's own address on your network, or an address your app controls.
- **`swapWithApproval` approves the token if needed.** That is one signature on a wallet that supports batched calls, and two (approve, then swap) otherwise, including the private-key `EvmWalletProvider` the script uses.
- **Credit only after delivery.** Poll `sodax.swaps.getStatus` until it reports `SOLVED` or `FAILED` (`NOT_FOUND` can come back for the first polls). On `SOLVED`, call `sodax.swaps.waitForIntentDelivery` with the destination chain and the `fill_tx_hash`, and credit only once it succeeds.

The same flow as a compiled, tested recipe: [accept any token on Base](https://docs.sodax.com/base/recipes/accept-any-token). Without code: the [swap widget](https://docs.sodax.com/widget). Over plain HTTP: the [Swaps API](https://docs.sodax.com/developers/http-api/swaps).

### Local Installation

Package can be locally installed by following this steps:

1. Clone this repository to your local machine.
2. `cd` into repository folder location.
3. Execute `pnpm install` command in your CLI to install dependencies.
4. Execute `pnpm run build` to build the packages.
5. In your app repository `package.json` file, define dependency named `"@sodax/sdk"` under `"dependencies"`. Instead of version define absolute path to your SDK repository `"file:<sdk-repository-path>"` (e.g. `"file:/Users/dev/.../operation-liquidity-layer/packages/sdk"`). Full example: `"@sodax/sdk": "file:/Users/dev/operation-liquidity-layer/sdk-new/packages/sdk"`.

### Local Development

How to setup local development

1. Clone repository.
2. Make sure you have [Node.js](https://nodejs.org/en/download/package-manager) v22.12+ and corresponding npm installed on your system.
3. Execute `pnpm install` command (from root of the project) in your CLI to install dependencies.
4. Make code changes.
   1. Do not forget to export TS files in same folder `index.ts`.
   2. Always import files using `.js` postfix.

### Functional Modules inside the SDK

Module support changes as networks are added, so it is not listed here. The live lists are [Supported networks](https://docs.sodax.com/developers/deployments/swaps-compatible-assets#supported-networks), [Supported swap tokens](https://docs.sodax.com/developers/deployments/swaps-compatible-assets#supported-swap-tokens) and the [money market assets](https://docs.sodax.com/money-market), all read from the backend config API (`GET https://api.sodax.com/v2/be/config/all`). In code, `sodax.swaps.getSupportedSwapTokens()` and `sodax.config.getSupportedSpokeChains()` return the swap tokens and networks bundled with your installed SDK version ([Where supported tokens come from](https://docs.sodax.com/developers/how-to/configure_sdk#where-supported-tokens-come-from)). Each module page below covers its own limits.

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/swaps" class="button secondary" data-icon="rotate">Swaps (Solver)</a> -  Cross-chain intent-based swaps

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/money_market" class="button secondary" data-icon="sack-dollar">Lend / Borrow (Money Market)</a>- Cross-chain lending and borrowing

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/bridge" class="button secondary" data-icon="bridge-suspension">Bridge</a>- Cross-chain token bridging

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/migration" class="button secondary" data-icon="truck">Migration</a>- Token migration (legacy bnUSD)

* bnUSD: between legacy chains (Sui, Stellar) and the new bnUSD on any other supported chain

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/leverage_yield" class="button secondary" data-icon="chart-line">Leverage Yield</a>- Leveraged-yield vaults on the Sonic hub

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/leverage_yield_apr" class="button secondary" data-icon="percent">Leverage Yield APR</a>- Steady-state APR for those vaults

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/functional-modules/staking" class="button secondary" data-icon="seedling">Staking</a>- SODA token staking

### Tooling Modules inside the SDK

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/tooling-modules/backend_api" class="button secondary" data-icon="plug">Backend API</a>- SODAX backend data and submit-tx endpoints

<a href="https://docs.sodax.com/developers/packages/foundation/sdk/tooling-modules/intent_relay_api" class="button secondary" data-icon="envelope">Intent Relay API</a>- Relayer API endpoint documentation

<a href="https://docs.sodax.com/developers/packages/foundation/swaps-api" class="button secondary" data-icon="code">Swaps API</a>- Standalone `@sodax/swaps-api` HTTP client

## AI agent docs

AI-readable docs for `@sodax/sdk` (and the other `@sodax/*` packages) are shipped via [`@sodax/skills`](https://github.com/gosodax/sodax-sdks/tree/main/packages/skills) — a separate npm package bundling Claude-Code SKILL.md files and a long-form knowledge tree.

**Recommended: [`skills` CLI](https://github.com/vercel-labs/skills)** — from your project root:

```bash
npx skills@latest add gosodax/sodax-sdks/packages/skills
```

**npm + `AGENTS.md` pointer** (fallback for web chats, or when you prefer a devDependency over the CLI):

```bash
pnpm add -D @sodax/skills
```

Then point your agent at `node_modules/@sodax/skills/AGENTS.md`. See [docs/ai-integration-guide.md](https://github.com/gosodax/sodax-sdks/blob/main/docs/ai-integration-guide.md) for all install modes and per-tool wiring.

***

## Contributing

We welcome contributions! Please see our [Contributing Guide](https://github.com/gosodax/sodax-sdks/blob/main/CONTRIBUTING.md) for details.

***

## Development Commands

```bash
# Install dependencies
pnpm install

# Build the package
pnpm build

# Run in development mode
pnpm dev

# Run type checking
pnpm checkTs

# Format code
pnpm pretty

# Lint code
pnpm lint
```

***

## License

* [MIT](https://github.com/gosodax/sodax-sdks/blob/main/LICENSE)
* The concentrated-liquidity helpers are derived from the PancakeSwap SDKs (`@pancakeswap/swap-sdk-core`, `v3-sdk` and `infinity-sdk`, MIT) and ship inside `@sodax/sdk`; see the [NOTICE](https://github.com/gosodax/sodax-sdks/blob/main/packages/pancakeswap-sdk/NOTICE).

***

## Support

* [GitHub Issues](https://github.com/gosodax/sodax-sdks/issues)
* [Discord Community](https://discord.gg/xM2Nh4S6vN)
