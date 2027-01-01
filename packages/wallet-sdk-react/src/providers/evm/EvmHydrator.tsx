import { useEffect, useMemo, useRef } from 'react';
import { useConfig, useConnectors, useAccount, usePublicClient, useWalletClient, useReconnect } from 'wagmi';
import { EvmWalletProvider } from '@sodax/wallet-sdk-core';
import { EvmXService } from '@/xchains/evm/EvmXService.js';
import { EvmXConnector } from '@/xchains/evm/EvmXConnector.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { usePersistHydrated } from '@/hooks/usePersistHydrated.js';
import { useWalletConfig } from '@/context/WalletConfigContext.js';
import { resolveEvmDefaults } from '@/utils/walletRpcConfig.js';

export const EvmHydrator = () => {
  const wagmiConfig = useConfig();
  const connectors = useConnectors();
  const { address, status, connector } = useAccount();
  const evmPublicClient = usePublicClient();
  const { data: evmWalletClient } = useWalletClient();
  const setXConnection = useXWalletStore(state => state.setXConnection);
  const unsetXConnection = useXWalletStore(state => state.unsetXConnection);
  const setWalletProvider = useXWalletStore(state => state.setWalletProvider);
  const userDisconnectedEvm = useXWalletStore(state => state.userDisconnected.EVM);
  const { reconnect } = useReconnect();
  const walletConfig = useWalletConfig();

  useEffect(() => {
    if (wagmiConfig) {
      EvmXService.getInstance().wagmiConfig = wagmiConfig;
    }
  }, [wagmiConfig]);

  const evmConnectors = useMemo(() => connectors.map(c => new EvmXConnector(c)), [connectors]);
  useEffect(() => {
    EvmXService.getInstance().setXConnectors(evmConnectors);
    useXWalletStore.getState().setXConnectors('EVM', evmConnectors);
  }, [evmConnectors]);

  // wagmi reconnects only once on mount, so retry when a wallet announces late (Hana) or status drops to
  // 'disconnected'.
  const hydrated = usePersistHydrated();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `connectors` is a re-fire trigger only — wagmi mipd appends new connectors when wallets announce post-mount, and we want to retry reconnect each time the list grows
  useEffect(() => {
    if (!hydrated) return;
    if (status !== 'disconnected') return;
    const state = useXWalletStore.getState();
    if (!state.xConnections.EVM) return;
    if (state.userDisconnected.EVM) return;
    reconnect();
  }, [hydrated, connectors, status, reconnect]);

  // Not gated on walletClient: on a chain outside wagmiConfig.chains it never resolves, which would hide the
  // connection. The ref skips the initial 'disconnected' tick, before wagmi has reconnected.
  const wasConnectedRef = useRef(false);
  useEffect(() => {
    if (status === 'connecting' || status === 'reconnecting') return;
    if (status === 'connected' && address && connector) {
      if (userDisconnectedEvm) return;
      wasConnectedRef.current = true;
      setXConnection('EVM', {
        xAccount: { address: address as string, xChainType: 'EVM' },
        xConnectorId: connector.id,
      });
    } else if (status === 'disconnected' && wasConnectedRef.current) {
      wasConnectedRef.current = false;
      unsetXConnection('EVM');
    }
  }, [address, status, connector, userDisconnectedEvm, setXConnection, unsetXConnection]);

  // A persisted connection counts as connected, so a failed reconnect clears the stale entry. Must stay after the
  // status effect, which would otherwise clear it on the initial 'disconnected' tick.
  useEffect(() => {
    if (hydrated && useXWalletStore.getState().xConnections.EVM) {
      wasConnectedRef.current = true;
    }
  }, [hydrated]);

  const walletProvider = useMemo(() => {
    if (!evmPublicClient || !evmWalletClient) return undefined;
    if (userDisconnectedEvm) return undefined;
    const defaults = resolveEvmDefaults(evmWalletClient.chain.id, walletConfig.EVM?.chains);
    return new EvmWalletProvider({
      walletClient: evmWalletClient,
      publicClient: evmPublicClient,
      defaults,
    });
  }, [evmPublicClient, evmWalletClient, walletConfig.EVM?.chains, userDisconnectedEvm]);

  useEffect(() => {
    setWalletProvider('EVM', walletProvider);
  }, [walletProvider, setWalletProvider]);

  return null;
};
