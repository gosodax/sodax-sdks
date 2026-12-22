import { useMemo } from 'react';
import { ConnectionContext, WalletContext } from '@solana/wallet-adapter-react';
import { type SolanaContextBridge, setSolanaContextBridge } from '@/providers/solana/contextBridge.js';

/**
 * Import this entry once, before `SodaxWalletProvider` renders, to use `useWallet()` and `useConnection()`
 * of `@solana/wallet-adapter-react`, or components built on them, inside `SodaxWalletProvider`.
 *
 * @example
 * import '@sodax/wallet-sdk-react/solana-wallet-adapter';
 */
const WalletAdapterContexts: SolanaContextBridge = ({ wallet, connection, children }) => {
  const connectionState = useMemo(() => ({ connection }), [connection]);
  return (
    <ConnectionContext.Provider value={connectionState}>
      <WalletContext.Provider value={wallet}>{children}</WalletContext.Provider>
    </ConnectionContext.Provider>
  );
};

setSolanaContextBridge(WalletAdapterContexts);
