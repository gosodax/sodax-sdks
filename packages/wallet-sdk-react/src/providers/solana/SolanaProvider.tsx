import { type ReactNode, useMemo, useState } from 'react';
import { createConnection } from '@sodax/solana-sdk';
import { useSolanaWallet } from '@sodax/solana-sdk/react';
import { ChainKeys } from '@sodax/types';
import type { SolanaTypeConfig } from '@/types/config.js';
import { SolanaHydrator } from './SolanaHydrator.js';
import { SolanaActions } from './SolanaActions.js';
import { getSolanaContextBridge } from './contextBridge.js';
import { SOLANA_DEFAULT_AUTO_CONNECT, SOLANA_DEFAULT_RPC_URL } from '@/constants.js';

type SolanaProviderProps = {
  children: ReactNode;
  /** Solana type slot — adapter settings + nested chain entries. */
  config: SolanaTypeConfig;
};

export const SolanaProvider = ({ children, config }: SolanaProviderProps) => {
  const autoConnect = config.autoConnect ?? SOLANA_DEFAULT_AUTO_CONNECT;
  const endpoint = config.chains?.[ChainKeys.SOLANA_MAINNET]?.rpcUrl ?? SOLANA_DEFAULT_RPC_URL;

  const wallet = useSolanaWallet({ autoConnect });
  const connection = useMemo(() => createConnection(endpoint, 'confirmed'), [endpoint]);
  // Fixed for this mount: switching it later would remount the whole app below.
  const [ContextBridge] = useState(getSolanaContextBridge);

  return (
    <>
      <SolanaHydrator wallet={wallet} connection={connection} />
      <SolanaActions wallet={wallet} />
      {ContextBridge ? (
        <ContextBridge wallet={wallet} connection={connection}>
          {children}
        </ContextBridge>
      ) : (
        children
      )}
    </>
  );
};
