# Reference: API Surface

The complete public export surface of `@sodax/wallet-sdk-react` v2. This is the **single source of truth** for "what can I import". If a symbol is not listed here, it is not part of the public API.

The `check:ai-imports` guard in `@sodax/skills` validates that every `import … from '@sodax/wallet-sdk-react'` statement in this knowledge tree (including sub-path imports) typechecks against the live `src/`. Symbol drift in prose (e.g. mentioning a hook that doesn't exist) is caught by reviewers — keep this file aligned with `packages/wallet-sdk-react/src/index.ts` exports.

---

## Barrel exports — `import { X } from '@sodax/wallet-sdk-react'`

### Components

| Symbol | Kind | Source |
|---|---|---|
| `SodaxWalletProvider` | React component | `SodaxWalletProvider.tsx` |
| `SodaxWalletProviderProps` | type | `SodaxWalletProvider.tsx` |
| `SodaxChainWalletsProvider` | React component: only the wallet code of the chain types in `wallets` | `SodaxChainWalletsProvider.tsx` |
| `SodaxChainWalletsProviderProps`, `SodaxChainWallets`, `ChainWallets<T>` | types: its props, its `wallets`, and one chain type's wallets | `SodaxChainWalletsProvider.tsx`, `chainWallets.ts` |
| `WalletConfigProvider` | React component (advanced — internal context) | `context/WalletConfigContext` |

### Hooks

See [`hooks.md`](./hooks.md) for full signatures. Names only:

- `useXAccount`, `useXAccounts`
- `useXConnect`, `useXDisconnect`
- `useXConnection`, `useXConnections`
- `useXConnectors`, `useXConnectorsByChain`
- `useIsWalletInstalled`
- `useChainGroups`, `useConnectedChains`
- `useConnectionFlow`
- `useBatchConnect`, `useBatchDisconnect`
- `useWalletModal`
- `useWalletProvider`
- `useXService`, `useXServices`
- `useEnabledChains`
- `useEvmSwitchChain`
- `useXSignMessage`

### Abstract classes (advanced — extend only when implementing a new chain)

| Symbol | Kind | Source |
|---|---|---|
| `XService` | abstract class | `core/XService` |
| `XConnector` | abstract class | `core/XConnector` |

### Imperative actions

| Symbol | Kind | Source |
|---|---|---|
| `getXChainType` | function | `actions/getXChainType` |
| `getXService` | function | `actions/getXService` |

### Utilities

| Symbol | Notes |
|---|---|
| `sortConnectors` | Stable-sort connectors by `preferred[]` then install state. See [`connectors.md`](./connectors.md). |
| `getEntryDefaults`, `getRpcUrl`, `resolveEvmDefaults` | Read defaults / RPC URL out of `SodaxWalletConfig` (advanced — for custom Hydrator-like code). |
| `isNativeToken`, `getWagmiChainId` | Small helpers — native-token check and `ChainKey` → wagmi numeric chain id. |

### Public interfaces

| Symbol | Kind | Source |
|---|---|---|
| `IXService` | interface | `types/interfaces` |
| `IXConnector` | interface | `types/interfaces` |
| `IWalletProvider` | re-export from `@sodax/types` | `types/index` |

### Account / connection types

| Symbol | Kind |
|---|---|
| `XAccount` | type |
| `XConnection` | type |

### Config types

Top-level:

| Symbol | Kind |
|---|---|
| `SodaxWalletConfig` | type |
| `ChainTypeConfig<T>` | generic type |
| `ChainEntry<K>` | generic type |
| `ChainMeta` | type |
| `ChainTypeOf<K>` | generic type |
| `WalletDefaultsByKey<K>` | generic type |

Per-chain aliases follow two naming patterns — one alias per chain family:

- `<Chain>TypeConfig` — per-slot config (e.g. `EvmTypeConfig`, `SolanaTypeConfig`)
- `<Chain>ChainEntry` — per-chain-key entry (e.g. `EvmChainEntry`, `BitcoinChainEntry`)

Replace `<Chain>` with `Evm | Solana | Sui | Bitcoin | Stellar | Injective | Near | Stacks | Tron`. Most consumers can derive these from `ChainTypeConfig<T>` / `ChainEntry<K>` instead of importing the per-chain alias directly.

Adapter-field types (only chains with React adapters):

| Symbol | Kind |
|---|---|
| `EvmAdapterFields` | type |
| `SolanaAdapterFields` | type |
| `SuiAdapterFields` | type |
| `PrivySource` | type — opaque value of `EvmAdapterFields.privy`; only `privy()` from the `/privy` sub-path creates one |

### Hook option / result types

Every hook also exports its options / result types alongside it. Naming pattern is `Use<Name>Options`, `Use<Name>Result` (or `Use<Name>Return`), and any inline value types in `PascalCase` (e.g. `ChainGroup`, `ConnectedChain`, `WalletModalState`, `ConnectionStatus`). See [`hooks.md`](./hooks.md) for the signature each pair belongs to.

---

## Sub-path exports — `import { X } from '@sodax/wallet-sdk-react/xchains/<chain>'`

Every sub-path exports `<chain>Wallets` (`evmWallets`, `bitcoinWallets`, …), the entry that `SodaxChainWalletsProvider` takes. Use it as is or as `evmWallets.with(settings)`, with the settings of that chain type's `SodaxWalletConfig` slot; its other members are internal.

Concrete chain classes live behind the same sub-paths. Opt into these only when you need `instanceof`, want to extend a class, or are wiring a custom connector list via `ChainTypeConfig.connectors`.

### Default pattern (most chains)

`/xchains/{bitcoin, evm, injective, near, solana, stacks, stellar, sui, tron}` re-export the chain's `XService` + `XConnector` classes — `EvmXService`/`EvmXConnector`, `SolanaXService`/`SolanaXConnector`, `BitcoinXService`/`BitcoinXConnector`, `StacksXService`/`StacksXConnector`, `StellarXService`/`StellarWalletsKitXConnector`, etc.

```ts
// @ai-snippets-skip
import { EvmXService, EvmXConnector } from '@sodax/wallet-sdk-react/xchains/evm';
```

### Chains with extra exports

| Sub-path | Beyond `XService`/`XConnector` |
|---|---|
| `/xchains/bitcoin` | `XverseXConnector`, `UnisatXConnector`, `OKXXConnector`, `BitcoinHanaXConnector` (4 wallet connectors), hook `useBitcoinXConnectors`, type `BtcWalletAddressType` |
| `/xchains/evm` | `createWagmiConfig` (function — also exported as alias `createWagmi`); `tryCookieToInitialState` (wraps wagmi's `cookieToInitialState` so a malformed SSR cookie yields `undefined` instead of throwing) |
| `/xchains/stacks` | `STACKS_PROVIDERS` (value), hook `useStacksXConnectors`, type `StacksProviderConfig` |

### Special case

| Sub-path | Notes |
|---|---|
| `/xchains/stellar` | Re-exports `StellarXService` + `StellarWalletsKitXConnector` , the concrete connector wrapping the bundled Stellar wallets kit: `@sodax/stellar-sdk/wallet`, a slice of `@creit.tech/stellar-wallets-kit` 2.8. |

---

## Privy email login — `import { X } from '@sodax/wallet-sdk-react/privy'`

Opt-in; the only entry that loads the optional peer `@privy-io/react-auth` (3.40+). See [`recipes/privy-email-login.md`](../recipes/privy-email-login.md).

| Symbol | Kind | Notes |
|---|---|---|
| `privy` | function `(options: PrivyOptions) => PrivySource` | Value for `EVM.privy`. Never throws: bad input warns and leaves the entry out |
| `PrivyOptions` | type | `appId` (required), `clientId?`, `defaultChain?` (EVM `ChainKey`, default Sonic), `showWalletUIs?`, `disconnectBehavior?` (`'logout'` \| `'detach'`, default `'logout'`), `appearance?`, `legal?` |
| `PRIVY_CONNECTOR_ID` | value `'privy'` | The connector id / `xConnectorId` of "Email (Privy)" |

If unsure what a sub-path exports, check the published `dist/`:

```bash
grep -E '^export' node_modules/@sodax/wallet-sdk-react/dist/xchains/<chain>/index.d.ts
```

---

## Peer dependencies (consumer must install)

| Package | Version |
|---|---|
| `react` | `>= 19` |
| `@tanstack/react-query` | `5.x` |
| `@privy-io/react-auth` | optional — only with `EVM.privy`; 3.40 or newer (older versions are left out with a warning) |

`@tanstack/react-query` is required at runtime — `<QueryClientProvider>` must wrap the wallet provider. v1 mounted one internally; v2 does not.

---

## Not exported (deliberately internal)

These exist in the source but are **not** part of the public API. Do not import from `@sodax/wallet-sdk-react/dist/...` to reach them.

- `useEthereumChainId` — read EVM chain id via wagmi's `useAccount().chainId` instead.
- `useInitChainServices` — used by the two providers only.
- `useXWalletStore` — Zustand store hook. Public hooks are the supported surface; if you need store access, file an issue describing the use case.

---

## What the v2 barrel does NOT re-export (vs v1)

For migration context only — these were on v1's barrel:

- All concrete `XService` / `XConnector` classes (now sub-path imports)
- `useXBalances` (moved to `@sodax/dapp-kit` with a new signature — see `migration/breaking-changes.md` § 10)
- `XWagmiProviders` (renamed to `SodaxWalletProvider`)
- `useXWagmiStore` (the store hook — v2 doesn't export the store hook under any name; use public hooks like `useXServices` / `useXConnections` instead)

See [`reference/imports.md`](../../../migration-v1-to-v2/knowledge/reference/imports.md) for the full v1→v2 import map.
