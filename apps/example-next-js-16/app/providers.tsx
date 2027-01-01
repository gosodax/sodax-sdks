'use client';

import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type SodaxChainWallets, SodaxChainWalletsProvider } from '@sodax/wallet-sdk-react';
import { bitcoinWallets } from '@sodax/wallet-sdk-react/xchains/bitcoin';
import { evmWallets } from '@sodax/wallet-sdk-react/xchains/evm';
import { injectiveWallets } from '@sodax/wallet-sdk-react/xchains/injective';
import { nearWallets } from '@sodax/wallet-sdk-react/xchains/near';
import { solanaWallets } from '@sodax/wallet-sdk-react/xchains/solana';
import { stacksWallets } from '@sodax/wallet-sdk-react/xchains/stacks';
import { stellarWallets } from '@sodax/wallet-sdk-react/xchains/stellar';
import { suiWallets } from '@sodax/wallet-sdk-react/xchains/sui';
import { SodaxProvider } from '@sodax/dapp-kit';
import { ChainKeys, type SodaxOptions } from '@sodax/sdk';
import { chains, features } from '@sodax/sdk/all';
import type { State as WagmiState } from 'wagmi';

const queryClient = new QueryClient();

// Public RPC is the default to keep `pnpm verify` work for ad-hoc local runs,
// but CI overrides via `SONIC_RPC_URL` to swap in a higher-quota endpoint
// (rate-limit on `rpc.soniclabs.com` has bitten preview deploys before).
const SONIC_RPC = process.env.SONIC_RPC_URL ?? 'https://rpc.soniclabs.com';

const sodaxConfig: SodaxOptions = { chains, features, hub: { rpcUrl: SONIC_RPC } };

export default function Providers({ children, initialState }: { children: ReactNode; initialState?: WagmiState }) {
  const wallets: SodaxChainWallets = {
    EVM: evmWallets.with({ ssr: true, reconnectOnMount: true, initialState }),
    SOLANA: solanaWallets,
    SUI: suiWallets,
    BITCOIN: bitcoinWallets,
    STELLAR: stellarWallets,
    INJECTIVE: injectiveWallets,
    NEAR: nearWallets,
    STACKS: stacksWallets.with({ chains: { [ChainKeys.STACKS_MAINNET]: 'mainnet' } }),
  };

  return (
    <SodaxProvider config={sodaxConfig}>
      <QueryClientProvider client={queryClient}>
        <SodaxChainWalletsProvider wallets={wallets}>{children}</SodaxChainWalletsProvider>
      </QueryClientProvider>
    </SodaxProvider>
  );
}
