# Initialize Sodax

An instance is made of the chain types and features you hand it, and the app's bundle holds those and no others. `chains` and `features` are required.

```ts
import { ChainKeys, Sodax } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({ chains: { evm }, features: { swaps } });
await sodax.config.initialize();   // optional; adds no tokens

const result = sodax.config.isValidSpokeChainKey(ChainKeys.ARBITRUM_MAINNET);   // returns boolean (sync)
```

- **`chains`**: the chain types where your users sign, send or read. Each comes from `@sodax/sdk/chains/<chain type>`. `evm` covers every EVM chain, and the hub (Sonic) is part of every instance. A swap, bridge or withdrawal can still pay out on a chain whose type is not listed.
- **`features`**: the features the app calls. Each comes from `@sodax/sdk/features/<feature>`. `sponsoring` needs `stellar` beside it.
- **Not listed**: reading a feature that is not listed, such as `sodax.moneyMarket` above, is a compile error, and at run time it throws with the import line to add. A parameter that names the chain a call acts on (where it signs, sends or reads) accepts only the chains of the listed chain types and the hub, so another chain there is a compile error; a destination accepts every chain. `getDetailedStatus` takes a source on an MPC-relay chain only when that chain type is listed. From JavaScript a feature method fails with `VALIDATION_FAILED` and `context.reason: 'chain-not-listed'`, on its own or as the `cause` of the method's own error code, and a `sodax.spoke` method fails with an `Error` that names the chain type to add. A status read of an MPC-relay source that is not listed fails with `LOOKUP_FAILED` when it reaches the record of that deposit, which on swaps and leverage yield is after the backend was asked. An instance made from `@sodax/sdk/all` accepts every chain key.
- **Chain keys**: `ListedChainKey<typeof sodax>` is the type of the instance's chain keys. Narrow a chain key typed `SpokeChainKey`, from a route or a selector, with `isListedChainKey(sodax, chainKey)` before the call, then build the params from it: type params by the listed keys (`SwapActionParams<ListedChainKey<typeof sodax>>`), because params typed for any chain key are refused.
- **Passing it around**: build one instance from one `chains` value and pass it as `typeof sodax`. An instance type is exact: it refuses an instance that lists more chain types. Shared code takes the feature service typed for its chains, `SwapService<ListedChainKey<typeof sodax>>`, which accepts the service of any instance that lists at least those chains. It takes the spoke as `typeof sodax.spoke`. A union of instance types that list different chains has no single `swap` to call.
- **Everything**: an app that uses every chain type and feature takes both records from `@sodax/sdk/all`: `import { chains, features } from '@sodax/sdk/all'`, then `new Sodax({ chains, features })`.

### With settings

A setting of one chain type or one feature goes on its entry with `entry.with(settings)`. The settings that belong to no entry stay on `new Sodax`.

```ts
import { Sodax, ChainKeys } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({
  // Per-chain settings sit on the entry of the chain's type, merged with packaged defaults at the field level.
  chains: {
    evm: evm.with({ [ChainKeys.ARBITRUM_MAINNET]: { rpcUrl: 'https://my-arbitrum-rpc.example.com' } }),
  },
  // Per-feature settings sit on the feature's entry: `partnerFee`, `useBackendSubmitTx`.
  features: {
    swaps: swaps.with({ partnerFee: { address: '0x0000000000000000000000000000000000000000', percentage: 10 } }),
  },
  // Sonic, for the hub and for calls that start on Sonic.
  hub: { rpcUrl: 'https://my-sonic-rpc.example.com' },
  // Backend API override. `baseURL` is the gateway ROOT (default: https://api.sodax.com/v1); each
  // service appends its own path below it (`/be`, `/swaps`, `/bridge`, `/sponsorships/stellar`).
  // A sandbox that serves `/config/*` at its bare origin has no `/be` mount, so say so with
  // `basePath: ''` — otherwise the data API requests `<origin>/be/config/all`.
  api: {
    baseApiConfig: { baseURL: 'https://my-sandbox-backend.example.com', basePath: '' },
  },
  // Solver endpoints (default: https://api.sodax.com/v1/intent + production contracts).
  solver: {
    solverApiEndpoint: 'https://my-solver.example.com',
  },
  // SDK log sink: 'console' (default) | 'silent' | a custom SodaxLogger. See logging.md.
  logger: 'silent',
});
await sodax.config.initialize();
```

The other settings on `new Sodax` are the global `fee` (the default for a feature whose own `partnerFee` is unset), `apiKey` (one instance-wide key, sent as `x-api-key` on every backend request; override per request via `RequestOverrideConfig.apiKey`; server-side only — in a browser, proxy instead, see https://docs.sodax.com/developers/how-to/api-key-good-practices), `analytics` and `relay`.

### Hub RPC failover (multiple endpoints)

The Sonic hub is read through two clients: the hub provider (wallet-address lookups, contract reads) and the Sonic spoke service (hub-chain allowance checks, gas estimation, intent creation). `hub` sets Sonic for both. It accepts an ordered `rpcUrls` list, wrapped internally in a viem `fallback()` transport that advances to the next endpoint when one fails.

```ts
import { Sodax } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({
  chains: { evm },
  features: { swaps },
  hub: {
    rpcUrls: ['https://rpc.soniclabs.com', 'https://sonic-backup.example.com'],
    rpcOptions: { retryCount: 3 }, // optional viem fallback() tuning
  },
});
await sodax.config.initialize();
```

> Omit `rpcUrls` to keep the single-endpoint default. The endpoint list is read once, when the instance is created.

### What `initialize()` does today

`config.initialize()` returns `{ ok: true }` without fetching anything: the instance keeps the packaged config merged with your constructor overrides, and `isInitialized()` stays `false`. Calling it once at startup is harmless; don't `await` it inside every feature call.

### Where supported tokens come from

The SDK knows the chains and tokens bundled with the installed `@sodax/sdk` version, and nothing newer. That decides what happens to a token the backend lists after your release:

| Path | Token check | Token newer than the installed SDK |
|---|---|---|
| `sodax.swaps`, `sodax.bridge`, `sodax.leverageYield` and their dapp-kit hooks | client side, against the bundled list, before any request | rejected (`unsupported token_src`, `Unsupported spoke chain token` (swaps, leverage yield) / `Unsupported spoke chain (<chain>) token` (bridge)) |
| `sodax.api.swaps`, `sodax.api.bridge`, `sodax.api.leverageYield` and the `useSwapsApi*`, `useBridgeApi*`, `useLeverageYieldApi*` hooks | backend, against its own list | accepted |

When the app must offer tokens the installed SDK does not bundle, or cannot upgrade: take the token list from `sodax.api.swaps.getTokens()` (bridge: `sodax.api.bridge.getTokens()`), and run the whole flow on the API client: quote, approve, create intent, sign and broadcast the returned `tx`, `submitTx`, poll status. See [`../features/swaps-api.md`](../features/swaps-api.md), [`../features/bridge-api.md`](../features/bridge-api.md) and [`../features/leverage-yield-api.md`](../features/leverage-yield-api.md). Otherwise, upgrade `@sodax/sdk` to get the new tokens on the feature services.

## Module-scope reads (no Sodax instance needed)

Some code runs at **module-load time** — constants files, utility modules, framework-provider configs — before any `Sodax` instance exists. For those, import the packaged-default constants directly from `@sodax/sdk` (re-exported from `@sodax/types`):

```ts
import { sodaxConfig, hubConfig } from '@sodax/sdk';

// Hub address constants
export const HUB_WALLET = hubConfig.addresses.hubWallet;
export const STAKING_ROUTER = hubConfig.addresses.stakingRouter;

// Full default config (every SodaxConfig field with packaged defaults)
export const DEFAULT_SOLVER_ENDPOINT = sodaxConfig.solver.solverApiEndpoint;
export const SUPPORTED_TOKENS_PER_CHAIN = sodaxConfig.swaps.supportedTokens;
```

| Need | Module-scope import (defaults only) | Instance-scope read (with overrides) |
|---|---|---|
| Hub contract addresses (assetManager, hubWallet, stakingRouter, etc.) | `hubConfig.addresses.*` | `sodax.config.getHubChainConfig().addresses.*` |
| Full default SodaxConfig (read-only snapshot) | `sodaxConfig.*` (e.g. `sodaxConfig.hub`, `sodaxConfig.moneyMarket`) | `sodax.config.sodaxConfig` |
| Per-chain spoke config (rpcUrl, nativeToken, addresses, supportedTokens, polling) | `spokeChainConfig[ChainKeys.X_MAINNET]` (from `@sodax/types` / `@sodax/sdk`) | `sodax.config.spokeChainConfig[ChainKeys.X_MAINNET]` *or* `sodax.config.getChainConfig(ChainKeys.X_MAINNET)` |
| Money market reserve assets | `sodaxConfig.moneyMarket.supportedReserveAssets` | `sodax.config.getMoneyMarketReserveAssets()` |

> **Static vs dynamic — and the override-gap consequence.** `sodaxConfig` / `hubConfig` / `spokeChainConfig` are **packaged-default snapshots** frozen at SDK release time. They are safe at module scope but **won't reflect settings passed to `new Sodax`** — those merge into `sodax.config` (the `ConfigService`) but never mutate the static imports. So once a `Sodax` instance exists, prefer the instance-scope readers in the right column above — particularly `sodax.config.spokeChainConfig` over the same-named static import — or you will silently fall back to the packaged defaults for any chain you customized.


## Cross-references

- [`README.md`](README.md) — recipe index.
- [`logging.md`](logging.md) — the `logger` constructor option in depth (presets + custom sinks).
- [`../architecture.md`](../architecture.md) — concepts behind these patterns.
- [`../reference/`](../reference/) — chain keys, error codes, public API surface.
