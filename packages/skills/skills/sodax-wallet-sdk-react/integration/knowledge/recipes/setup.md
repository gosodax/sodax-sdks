# Recipe: Setup

Install and wire `@sodax/wallet-sdk-react` into a React project. **Always do this first** — every other recipe assumes a SODAX wallet provider is mounted.

**Depends on:** None

---

## Install

```bash
pnpm add @sodax/wallet-sdk-react @tanstack/react-query
```

Peer dependencies:

```json
{
  "react": ">=19",
  "@tanstack/react-query": "5.x"
}
```

---

## Wire `SodaxWalletProvider`

Top-level keys on `SodaxWalletConfig` are chain-type slots — **omit a slot to skip mounting that adapter**, pass `{}` to mount with SDK defaults. `<QueryClientProvider>` must wrap `<SodaxWalletProvider>`.

```tsx
// providers.tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SodaxWalletProvider, type SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import { ChainKeys } from '@sodax/types';

const queryClient = new QueryClient();

const walletConfig: SodaxWalletConfig = {
  EVM: {
    ssr: true, // Next.js — keep true for SSR-safe hydration. Drop for Vite/CRA.
    chains: {
      [ChainKeys.SONIC_MAINNET]: { rpcUrl: 'https://rpc.soniclabs.com' },
      [ChainKeys.ETHEREUM_MAINNET]: { rpcUrl: 'https://ethereum-rpc.publicnode.com' },
      [ChainKeys.BSC_MAINNET]: { rpcUrl: 'https://bsc-dataseed.binance.org' },
    },
  },
  // BITCOIN: {},  // mount with SDK defaults
  // SOLANA: { chains: { [ChainKeys.SOLANA_MAINNET]: { rpcUrl: '...' } } },
};

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SodaxWalletProvider config={walletConfig}>{children}</SodaxWalletProvider>
    </QueryClientProvider>
  );
}
```

---

## Load only the wallet code the app uses

`SodaxWalletProvider` brings the wallet code of every chain type into the bundle, whatever `config` lists. When the app knows its chain types, mount `SodaxChainWalletsProvider` instead: same settings, same hooks, and the bundle holds only the chain types it lists.

```tsx
// providers.tsx
'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SodaxChainWalletsProvider, type SodaxChainWallets } from '@sodax/wallet-sdk-react';
import { bitcoinWallets } from '@sodax/wallet-sdk-react/xchains/bitcoin';
import { evmWallets } from '@sodax/wallet-sdk-react/xchains/evm';
import { ChainKeys } from '@sodax/types';

const queryClient = new QueryClient();

const wallets: SodaxChainWallets = {
  EVM: evmWallets.with({
    ssr: true,
    chains: { [ChainKeys.SONIC_MAINNET]: { rpcUrl: 'https://rpc.soniclabs.com' } },
  }),
  BITCOIN: bitcoinWallets, // the same as `BITCOIN: {}`
};

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SodaxChainWalletsProvider wallets={wallets}>{children}</SodaxChainWalletsProvider>
    </QueryClientProvider>
  );
}
```

- `<chain>Wallets` comes from `@sodax/wallet-sdk-react/xchains/<chain>`, the chain type in lower case. The slot is the chain type in upper case.
- `.with(settings)` takes the value of that slot in `SodaxWalletConfig`. Never pass settings as the slot itself: `{ EVM: { ssr: true } }` is a type error and throws on mount.
- List every chain type from the first mount. Do not add one later with `import()` and a new `key`: mounting without a chain type deletes its saved connection, so its users connect again after each page reload.
- Mount one of the two providers, never both. Keep `SodaxWalletProvider` when the app offers every chain type or picks them from data at run time.

Wherever another recipe shows `SodaxWalletProvider config={…}`, the same settings go in `.with()`.

---

## Mount point per framework

| Framework | Where to mount `<Providers>` | `EVM.ssr` |
|---|---|---|
| Next.js (App Router) | `app/layout.tsx`, inside `<body>`. Mark the providers file `'use client'`. Pair with [`recipes/ssr-setup.md`](../../../migration-v1-to-v2/knowledge/recipes/ssr-setup.md) if you need wagmi cookie hydration. | `true` |
| Vite + React | `main.tsx`, wrap `<App />` directly. | omit (defaults `false`) |
| Create React App | `index.tsx`, wrap `<App />` directly. | omit |
| Remix / Tanstack Start | Root route component, marked client-only. Same as Next.js. | `true` |

For wagmi cookie hydration in App Router, also see [`recipes/ssr-setup.md`](../../../migration-v1-to-v2/knowledge/recipes/ssr-setup.md).

---

## Chain-type slots

| Slot | React adapter mounted? | Notes |
|---|---|---|
| `EVM` | ✅ wagmi | One connection across every configured EVM chain. WalletConnect opt-in via `EVM.walletConnect.projectId`. |
| `SOLANA` | ✅ bundled Wallet Standard adapter | `autoConnect` defaults to `true`. |
| `SUI` | ✅ `@mysten/dapp-kit-react` | `network` defaults to `'mainnet'`. |
| `BITCOIN` / `STELLAR` / `INJECTIVE` / `NEAR` / `STACKS` / `TRON` | ❌ no React adapter | Service auto-registered at mount. Connector list shipped per chain. |

For chain key constants and per-chain entry shapes, see [`../reference/chain-support.md`](../reference/chain-support.md).

---

## Use Solana's own hooks

Only when the app, or a component library it uses, calls `useWallet()` or `useConnection()` from `@solana/wallet-adapter-react`. Keep that package installed and add one import in the providers file:

```tsx
import '@sodax/wallet-sdk-react/solana-wallet-adapter';
```

Those hooks then return the wallet and connection SODAX uses, anywhere inside `SodaxWalletProvider`. Do not mount a second Solana `WalletProvider`. Apps that only use SODAX hooks skip this and install no `@solana/*` package.

---

## Enable WalletConnect (optional)

Add WalletConnect support for Fireblocks / Ledger Live / mobile-only EVM wallets by setting `EVM.walletConnect.projectId`:

```tsx
// @ai-snippets-skip
const walletConfig: SodaxWalletConfig = {
  EVM: {
    ssr: true,
    walletConnect: {
      projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID!,
      // Optional: showQrModal, metadata, qrModalOptions — see WalletConnectParameters
    },
    chains: { /* ... */ },
  },
};
```

Get a project ID from [cloud.walletconnect.com](https://cloud.walletconnect.com). Omit `walletConnect` entirely to disable — v2 falls back to EIP-6963 injected wallets only. Full pattern in [`walletconnect-setup.md`](./walletconnect-setup.md).

---

## Config is captured once on mount

Both providers freeze their `config` or `wallets` prop on first render. Subsequent re-renders with a new reference have **no effect**. To swap config at runtime, remount with a new `key`:

```tsx
// @ai-snippets-skip
<SodaxWalletProvider key={configVersion} config={walletConfig}>
  {children}
</SodaxWalletProvider>
```

---

## Pair with `@sodax/dapp-kit` (optional)

If you also use `@sodax/dapp-kit` for SDK feature hooks, mount `SodaxProvider` outermost:

```tsx
// @ai-snippets-skip
<SodaxProvider config={sodaxConfig}>
  <QueryClientProvider client={queryClient}>
    <SodaxWalletProvider config={walletConfig}>{children}</SodaxWalletProvider>
  </QueryClientProvider>
</SodaxProvider>
```

`SodaxProvider` (from dapp-kit) wraps the lot. `QueryClientProvider` must wrap `SodaxWalletProvider` because hooks inside use React Query.

---

## Verification

```bash
# 1. Type check
pnpm checkTs

# 2. Provider mounted exactly once
grep -rnE "<Sodax(ChainWallets|Wallet)Provider" <user-src> --include="*.tsx" | grep -v "import" | wc -l
# expect 1

# 3. QueryClientProvider wraps SodaxWalletProvider
# (manual — confirm nesting in providers.tsx)
```

---

## Next steps

- [`connect-button.md`](./connect-button.md) — single-chain connect/disconnect button
- [`multi-chain-modal.md`](./multi-chain-modal.md) — multi-chain headless wallet modal
- [`bridge-to-sdk.md`](./bridge-to-sdk.md) — pass `walletProvider` to `@sodax/sdk` calls
