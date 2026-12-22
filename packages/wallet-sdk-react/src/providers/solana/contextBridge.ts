import type { ComponentType, ReactNode } from 'react';
import type { SolanaConnection } from '@sodax/solana-sdk';
import type { SolanaWalletState } from '@sodax/solana-sdk/react';

export type SolanaContextBridge = ComponentType<{
  wallet: SolanaWalletState;
  connection: SolanaConnection;
  children: ReactNode;
}>;

let bridge: SolanaContextBridge | undefined;

/** Set by the `./solana-wallet-adapter` entry, so only apps that import it load `@solana/wallet-adapter-react`. */
export const setSolanaContextBridge = (component: SolanaContextBridge): void => {
  bridge = component;
};

// Returned from a function so `useState` does not call the component itself.
export const getSolanaContextBridge = (): SolanaContextBridge | undefined => bridge;
