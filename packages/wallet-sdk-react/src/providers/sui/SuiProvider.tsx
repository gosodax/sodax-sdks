import { useMemo, type ReactNode } from 'react';
import { ChainKeys } from '@sodax/types';
import { createDAppKit, DAppKitProvider } from '@mysten/dapp-kit-react';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import type { SuiTypeConfig } from '@/types/config.js';
import { SuiHydrator } from './SuiHydrator.js';
import { SuiActions } from './SuiActions.js';
import { SUI_DEFAULT_AUTO_CONNECT, SUI_DEFAULT_GRPC_URLS, SUI_DEFAULT_NETWORK } from '@/constants.js';

type SuiProviderProps = {
  children: ReactNode;
  config: SuiTypeConfig;
};

export const SuiProvider = ({ children, config }: SuiProviderProps) => {
  const autoConnect = config.autoConnect ?? SUI_DEFAULT_AUTO_CONNECT;
  const network = config.network ?? SUI_DEFAULT_NETWORK;
  const suiChain = config.chains?.[ChainKeys.SUI_MAINNET];
  // The entry type rejects both; for untyped callers, picking one would split reads and signing across nodes.
  if (suiChain?.grpcUrl && suiChain?.rpcUrl) {
    throw new Error('[SuiProvider] chains.sui accepts `grpcUrl` or `rpcUrl`, not both');
  }
  const grpcUrl = suiChain?.grpcUrl ?? suiChain?.rpcUrl ?? SUI_DEFAULT_GRPC_URLS[network];

  if (!grpcUrl) {
    throw new Error(`[SuiProvider] no default gRPC endpoint for network "${network}" — pass chains.sui.grpcUrl`);
  }

  // Safe to rebuild: dApp Kit de-dupes wallet registration at module level and subscribes only on store mount.
  const dAppKit = useMemo(
    () =>
      createDAppKit({
        networks: [network],
        createClient: () => new SuiGrpcClient({ network, baseUrl: grpcUrl }),
        autoConnect,
      }),
    [network, grpcUrl, autoConnect],
  );

  return (
    <DAppKitProvider dAppKit={dAppKit}>
      <SuiHydrator grpcUrl={grpcUrl} />
      <SuiActions />
      {children}
    </DAppKitProvider>
  );
};
