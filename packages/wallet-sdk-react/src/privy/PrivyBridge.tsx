import { useEffect, useMemo, useRef } from 'react';
import {
  type ConnectedWallet,
  type LinkedAccountWithMetadata,
  useCreateWallet,
  useLogin,
  usePrivy,
  useSendTransaction,
  useWallets,
} from '@privy-io/react-auth';
import { isRecord } from '@/shared/guards.js';
import { PrivySponsoredTransactionError } from './errors.js';
import type { EmbeddedWallet, PrivyRuntime } from './runtime.js';

// Codes Privy documents for a request it denies or cannot sign or broadcast ("API error codes", checked 2026-12-22).
const REFUSAL_CODES: ReadonlySet<unknown> = new Set([
  'transaction_broadcast_failure', // for example a call that reverts in Privy's simulation
  'insufficient_funds', // the app's gas credits ran out, or the wallet cannot cover the value
  'policy_violation',
  'no_valid_user_session_keys',
  'user_session_keys_expired',
]);

type PrivyBridgeProps = {
  runtime: PrivyRuntime;
  /** Unset means the Privy dashboard decides, so Privy's screens may be on. */
  showWalletUIs?: boolean;
};

/** The only place Privy hooks run: mirrors Privy state into the runtime the connector reads. */
export function PrivyBridge({ runtime, showWalletUIs }: PrivyBridgeProps) {
  const { ready, authenticated, user, error, logout, isModalOpen } = usePrivy();
  // Not `useWallets().ready`: it also waits on external-wallet connectors, which this config turns off.
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { sendTransaction } = useSendTransaction();
  // Stable callbacks: Privy re-registers them when the object identity changes.
  const callbacks = useMemo(
    () => ({
      onComplete: () => runtime.loginCompleted(),
      onError: (code: string) => runtime.loginFailed(code),
    }),
    [runtime],
  );
  const { login } = useLogin(callbacks);

  // Privy's hook handles are not stable; the runtime gets one ops object that reads the latest.
  const latest = useRef({ login, logout, createWallet, sendTransaction, user });
  useEffect(() => {
    latest.current = { login, logout, createWallet, sendTransaction, user };
  });

  useEffect(() => {
    runtime.attach({
      login: () => latest.current.login(),
      logout: () => latest.current.logout(),
      createWallet: () => latest.current.createWallet(),
      sendSponsoredTransaction: async tx => {
        const { user, sendTransaction } = latest.current;
        const account = user?.linkedAccounts
          .filter(isEmbeddedEthereumAccount)
          .find(a => a.address.toLowerCase() === tx.from.toLowerCase());
        if (!account) {
          throw new PrivySponsoredTransactionError(
            'The Privy wallet for this transaction is not available (logged out or switched); nothing was sent.',
          );
        }
        if (!isTeeAccount(account)) {
          throw new PrivySponsoredTransactionError(
            'Gas sponsorship needs a TEE wallet; nothing was sent. Turn on TEE execution in the Privy dashboard.',
          );
        }
        try {
          const result = await sendTransaction(
            { from: tx.from, to: tx.to, data: tx.data, value: tx.value, chainId: tx.chainId },
            { sponsor: true, address: tx.from },
          );
          return result.hash;
        } catch (error) {
          // Privy's screens offer a retry inside this one call, so with them on a refusal may follow a send that went out.
          if (showWalletUIs === false && isRecord(error) && REFUSAL_CODES.has(error.code)) {
            throw new PrivySponsoredTransactionError(
              `Privy did not broadcast the transaction (${error.code}); nothing was sent.`,
              undefined,
              error,
            );
          }
          throw error;
        }
      },
    });
    return () => runtime.unmount();
  }, [runtime, showWalletUIs]);

  const wallet = pickEmbeddedWallet(wallets);
  const embedded = useMemo(() => (wallet ? toEmbeddedWallet(wallet) : undefined), [wallet]);
  const hasEmbeddedAccount = user?.linkedAccounts.some(isEmbeddedEthereumAccount) ?? false;
  const userLoaded = user !== null;

  useEffect(() => {
    runtime.publish({ ready, authenticated, error, userLoaded, hasEmbeddedAccount, embedded, modalOpen: isModalOpen });
  }, [runtime, ready, authenticated, error, userLoaded, hasEmbeddedAccount, embedded, isModalOpen]);

  return null;
}

// Deterministic: the user's first HD wallet, not whichever one Privy lists first.
function pickEmbeddedWallet(wallets: ConnectedWallet[]): ConnectedWallet | undefined {
  const embedded = wallets.filter(wallet => wallet.walletClientType === 'privy');
  return embedded.find(wallet => wallet.walletIndex === 0) ?? embedded[0];
}

function toEmbeddedWallet(wallet: ConnectedWallet): EmbeddedWallet {
  return {
    address: wallet.address,
    getEthereumProvider: () => wallet.getEthereumProvider(),
    switchChain: chainId => wallet.switchChain(chainId),
  };
}

type EmbeddedWalletAccount = Extract<LinkedAccountWithMetadata, { type: 'wallet' }>;

function isEmbeddedEthereumAccount(account: LinkedAccountWithMetadata): account is EmbeddedWalletAccount {
  return account.type === 'wallet' && account.walletClientType === 'privy' && account.chainType === 'ethereum';
}

// Privy only sponsors TEE wallets (recoveryMethod 'privy-v2' with an id), so a non-TEE wallet is refused
// before anything reaches Privy.
function isTeeAccount(account: EmbeddedWalletAccount): boolean {
  return Boolean(account.id) && account.recoveryMethod === 'privy-v2';
}
