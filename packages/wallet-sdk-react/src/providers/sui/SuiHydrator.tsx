import { useEffect, useMemo, useRef } from 'react';
import {
  getWalletUniqueIdentifier,
  useCurrentAccount,
  useCurrentClient,
  useCurrentWallet,
  useDAppKit,
  useWallets,
} from '@mysten/dapp-kit-react';
import { Transaction } from '@mysten/sui/transactions';
import { SuiWalletProvider } from '@sodax/wallet-sdk-core';
import { ChainKeys, type SuiTransaction } from '@sodax/types';
import { SuiXConnector } from '@/xchains/sui/SuiXConnector.js';
import { SuiXService } from '@/xchains/sui/SuiXService.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { useWalletConfig } from '@/context/WalletConfigContext.js';
import { getEntryDefaults } from '@/utils/walletRpcConfig.js';

type SuiHydratorProps = {
  /** Resolved by SuiProvider so the endpoint is decided in exactly one place. */
  grpcUrl: string;
};

/** Mirrors the `@mysten/dapp-kit-react` hooks into the SuiXService singleton and the store. */
export const SuiHydrator = ({ grpcUrl }: SuiHydratorProps): null => {
  const dAppKit = useDAppKit();
  const suiClient = useCurrentClient();
  const currentWallet = useCurrentWallet();
  const suiAccount = useCurrentAccount();
  const suiWallets = useWallets();
  const setXConnection = useXWalletStore(state => state.setXConnection);
  const unsetXConnection = useXWalletStore(state => state.unsetXConnection);
  const setWalletProvider = useXWalletStore(state => state.setWalletProvider);
  const walletConfig = useWalletConfig();
  const suiDefaults = getEntryDefaults<typeof ChainKeys.SUI_MAINNET>(walletConfig.SUI?.chains?.[ChainKeys.SUI_MAINNET]);

  // SuiXService balance methods read these from the singleton.
  useEffect(() => {
    const service = SuiXService.getInstance();
    if (suiClient) service.suiClient = suiClient;
    if (currentWallet) service.suiWallet = currentWallet;
    if (suiAccount) service.suiAccount = suiAccount;
  }, [suiClient, currentWallet, suiAccount]);

  // `useWallets` returns a new array on every render, even when the wallets are unchanged.
  const suiConnectors = useMemo(() => suiWallets.map(wallet => new SuiXConnector(wallet)), [suiWallets]);
  useEffect(() => {
    SuiXService.getInstance().setXConnectors(suiConnectors);
    useXWalletStore.getState().setXConnectors('SUI', suiConnectors);
  }, [suiConnectors]);

  const wasConnectedRef = useRef(!!useXWalletStore.getState().xConnections.SUI);
  useEffect(() => {
    if (currentWallet && suiAccount?.address) {
      wasConnectedRef.current = true;
      setXConnection('SUI', {
        xAccount: { address: suiAccount.address, xChainType: 'SUI' },
        xConnectorId: getWalletUniqueIdentifier(currentWallet),
      });
    } else if (wasConnectedRef.current) {
      wasConnectedRef.current = false;
      unsetXConnection('SUI');
    }
  }, [currentWallet, suiAccount, setXConnection, unsetXConnection]);

  // Built from hook values: the singleton is synced in an effect, so during render it still holds the previous values.
  const walletProvider = useMemo(() => {
    if (!suiAccount) return undefined;
    return new SuiWalletProvider({
      grpcUrl,
      address: suiAccount.address,
      // dApp Kit's signer takes options, ours positional arguments; `account` pins signing to the connected account.
      signTransaction: async (txn: SuiTransaction) =>
        dAppKit.signTransaction({ transaction: Transaction.from(await txn.toJSON()), account: suiAccount }),
      defaults: suiDefaults,
    });
  }, [dAppKit, grpcUrl, suiAccount, suiDefaults]);

  useEffect(() => {
    setWalletProvider('SUI', walletProvider);
  }, [walletProvider, setWalletProvider]);

  return null;
};
