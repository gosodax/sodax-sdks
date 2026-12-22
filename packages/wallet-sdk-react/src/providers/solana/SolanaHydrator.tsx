import { useEffect, useMemo, useRef } from 'react';
import type { SolanaConnection } from '@sodax/solana-sdk';
import type { SolanaWalletState } from '@sodax/solana-sdk/react';
import { SolanaWalletProvider } from '@sodax/wallet-sdk-core';
import { ChainKeys } from '@sodax/types';
import { SolanaXService } from '@/xchains/solana/SolanaXService.js';
import { SolanaXConnector } from '@/xchains/solana/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { useWalletConfig } from '@/context/WalletConfigContext.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';

type SolanaHydratorProps = {
  wallet: SolanaWalletState;
  connection: SolanaConnection;
};

/**
 * Hydrates the Solana wallet and connection of `SolanaProvider` into the SolanaXService singleton and store.
 */
export const SolanaHydrator = ({ wallet: solanaWallet, connection }: SolanaHydratorProps) => {
  const setXConnection = useXWalletStore(state => state.setXConnection);
  const unsetXConnection = useXWalletStore(state => state.unsetXConnection);
  const setWalletProvider = useXWalletStore(state => state.setWalletProvider);
  const walletConfig = useWalletConfig();
  const solanaDefaults = getEntryDefaults<typeof ChainKeys.SOLANA_MAINNET>(
    walletConfig.SOLANA?.chains?.[ChainKeys.SOLANA_MAINNET],
  );

  useEffect(() => {
    SolanaXService.getInstance().connection = connection;
  }, [connection]);

  // The wallet is a new object every render — keep a ref so effects
  // can read the full object without listing it as a dep.
  // Empty deps array means this effect runs after every render to keep the ref fresh.
  const solanaWalletRef = useRef(solanaWallet);
  useEffect(() => {
    solanaWalletRef.current = solanaWallet;
  });

  // Memoize installed connectors. solanaWallet.wallets is an unstable array reference,
  // but we only care about the installed subset and stable adapter identity.
  const solanaConnectors = useMemo(
    () =>
      solanaWallet.wallets
        .filter(wallet => wallet.readyState === 'Installed')
        .map(wallet => new SolanaXConnector(wallet)),
    [solanaWallet.wallets],
  );

  useEffect(() => {
    SolanaXService.getInstance().setXConnectors(solanaConnectors);
    useXWalletStore.getState().setXConnectors('SOLANA', solanaConnectors);
  }, [solanaConnectors]);

  const wasConnectedRef = useRef(!!useXWalletStore.getState().xConnections.SOLANA);
  useEffect(() => {
    if (solanaWallet.connected && solanaWallet.publicKey) {
      wasConnectedRef.current = true;
      setXConnection('SOLANA', {
        xAccount: { address: solanaWallet.publicKey.toString(), xChainType: 'SOLANA' },
        xConnectorId: `${solanaWallet.wallet?.adapter.name}`,
      });
    } else if (wasConnectedRef.current) {
      wasConnectedRef.current = false;
      unsetXConnection('SOLANA');
    }
  }, [solanaWallet.connected, solanaWallet.publicKey, solanaWallet.wallet, setXConnection, unsetXConnection]);

  // Memoize wallet provider. Must wait for publicKey to be available — without it,
  // SolanaWalletProvider.getWalletAddress() throws "Wallet public key is not initialized".
  // Use solanaWallet directly (not ref) because useMemo runs DURING render, before the
  // effect that syncs the ref — ref would be one render behind.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solanaWallet object ref changes every render but we only care about the listed primitive/stable fields; adding solanaWallet itself would defeat memoization
  const walletProvider = useMemo(() => {
    if (solanaWallet.connected && solanaWallet.publicKey && solanaWallet.wallet) {
      return new SolanaWalletProvider({
        wallet: solanaWallet,
        endpoint: connection.rpcEndpoint,
        defaults: solanaDefaults,
      });
    }
    return undefined;
  }, [solanaWallet.connected, solanaWallet.publicKey, solanaWallet.wallet, connection, solanaDefaults]);

  useEffect(() => {
    SolanaXService.getInstance().wallet = solanaWalletRef.current;
    setWalletProvider('SOLANA', walletProvider);
  }, [walletProvider, setWalletProvider]);

  return null;
};
