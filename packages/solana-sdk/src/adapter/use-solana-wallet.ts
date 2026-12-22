import type { Wallet, WalletContextState } from '@solana/wallet-adapter-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicKey } from '../core/public-key.js';
import type { InstalledOr } from '../web3-types.js';
import {
  type SendingConnection,
  type SendTransactionOptions,
  type SignAllTransactionsMethod,
  type SignInMethod,
  type SignMessageMethod,
  type SignTransactionMethod,
  StandardWalletAdapter,
} from './standard-wallet-adapter.js';
import type { AnyTransaction } from './transaction.js';
import { type StandardWallet, useStandardWallets } from './use-standard-wallets.js';
import { useStoredName } from './use-stored-name.js';
import { WalletError } from './wallet-error.js';

type WalletState = {
  autoConnect: boolean;
  wallets: StandardWallet[];
  wallet: StandardWallet | null;
  publicKey: PublicKey | null;
  connected: boolean;
  connecting: boolean;
  disconnecting: boolean;
  select(name: string | null): void;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendTransaction(
    transaction: AnyTransaction,
    connection: SendingConnection,
    options?: SendTransactionOptions,
  ): Promise<string>;
  signTransaction: SignTransactionMethod | undefined;
  signAllTransactions: SignAllTransactionsMethod | undefined;
  signMessage: SignMessageMethod | undefined;
  signIn: SignInMethod | undefined;
};

/** What `useWallet()` of `@solana/wallet-adapter-react` returns, in its own type where the app installs that package. */
export type SolanaWalletState = InstalledOr<WalletState, WalletContextState>;

/** One entry of `SolanaWalletState.wallets`. */
export type SolanaWallet = InstalledOr<StandardWallet, Wallet>;

const isWalletContextState = (state: WalletState | WalletContextState): state is WalletContextState =>
  state.wallets.every(({ adapter }) => adapter instanceof StandardWalletAdapter);

/** Connects the page's Solana wallets: remembers the selected one and mirrors its state into React. */
export function useSolanaWallet({ autoConnect }: { autoConnect: boolean }): SolanaWalletState {
  const wallets = useStandardWallets();
  const [name, setName] = useStoredName();
  const wallet = useMemo(() => wallets.find(({ adapter }) => adapter.name === name) ?? null, [wallets, name]);
  const adapter = wallet?.adapter;

  const [publicKey, setPublicKey] = useState(adapter?.publicKey ?? null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  // The wallet each attempt is for, so a prompt left open by one wallet never holds back or deselects another.
  const connectingTo = useRef<typeof adapter>(undefined);
  const disconnectingFrom = useRef<typeof adapter>(undefined);
  const isUnloading = useRef(false);
  const hasUserSelected = useRef(false);
  const attemptedAutoConnect = useRef<typeof adapter>(undefined);

  // Lets `connect` run right after `select`, before the render that brings in the selected wallet.
  const selected = useRef(adapter);
  useEffect(() => {
    selected.current = adapter;
  }, [adapter]);

  // Some wallets disconnect while the page unloads. Ignoring that keeps the user connected after a reload.
  useEffect(() => {
    const markUnloading = () => {
      isUnloading.current = true;
    };
    window.addEventListener('beforeunload', markUnloading);
    return () => window.removeEventListener('beforeunload', markUnloading);
  }, []);

  const report = useCallback((error: WalletError, source?: typeof adapter): WalletError => {
    if (!isUnloading.current) console.error(error, source);
    return error;
  }, []);

  const endConnecting = useCallback((target: typeof adapter) => {
    if (connectingTo.current !== target) return;
    connectingTo.current = undefined;
    setConnecting(false);
  }, []);

  const endDisconnecting = useCallback((target: typeof adapter) => {
    if (disconnectingFrom.current !== target) return;
    disconnectingFrom.current = undefined;
    setDisconnecting(false);
  }, []);

  useEffect(() => {
    if (!adapter) return;
    const onConnect = (key: PublicKey) => setPublicKey(key);
    const onDisconnect = () => {
      if (isUnloading.current) return;
      setPublicKey(null);
      setName(null);
    };
    const onError = (error: WalletError) => void report(error, adapter);
    setPublicKey(adapter.publicKey);
    adapter.on('connect', onConnect).on('disconnect', onDisconnect).on('error', onError);
    return () => {
      adapter.off('connect', onConnect).off('disconnect', onDisconnect).off('error', onError);
      if (isUnloading.current) return;
      setPublicKey(null);
      endConnecting(adapter);
      endDisconnecting(adapter);
    };
  }, [adapter, endConnecting, endDisconnecting, report, setName]);

  const changeWallet = useCallback(
    (next: string | null) => {
      const current = selected.current;
      if (next === name && next === (current?.name ?? null)) return;
      if (next !== current?.name) void current?.disconnect();
      selected.current = wallets.find(({ adapter }) => adapter.name === next)?.adapter;
      setName(next);
    },
    [name, setName, wallets],
  );

  const select = useCallback(
    (next: string | null) => {
      hasUserSelected.current = true;
      changeWallet(next);
    },
    [changeWallet],
  );

  /** Deselects the wallet when `start` fails, so the user can pick again. */
  const runConnect = useCallback(
    async (target: StandardWalletAdapter, start: () => Promise<void>) => {
      connectingTo.current = target;
      setConnecting(true);
      try {
        await start();
      } catch (error) {
        if (selected.current === target) changeWallet(null);
        throw error;
      } finally {
        endConnecting(target);
      }
    },
    [changeWallet, endConnecting],
  );

  const connected = publicKey !== null;
  useEffect(() => {
    if (attemptedAutoConnect.current !== adapter) attemptedAutoConnect.current = undefined;
    if (!autoConnect || !adapter || attemptedAutoConnect.current || connected) return;
    if (connectingTo.current === adapter) return;
    attemptedAutoConnect.current = adapter;
    // A wallet the user just picked may prompt; one remembered from an earlier visit must not.
    runConnect(adapter, () => (hasUserSelected.current ? adapter.connect() : adapter.autoConnect())).catch(() => {
      // Already reported through the adapter's `error` event
    });
  }, [autoConnect, adapter, connected, runConnect]);

  const connect = useCallback(async () => {
    const target = selected.current;
    if (!target) throw report(new WalletError('WalletNotSelectedError'));
    if (connectingTo.current === target || disconnectingFrom.current === target || target.connected) return;
    await runConnect(target, () => target.connect());
  }, [report, runConnect]);

  const disconnect = useCallback(async () => {
    const target = selected.current;
    if (!target || disconnectingFrom.current === target) return;
    disconnectingFrom.current = target;
    setDisconnecting(true);
    try {
      await target.disconnect();
    } finally {
      endDisconnecting(target);
    }
  }, [endDisconnecting]);

  // The adapter gains and loses its signing methods as it connects, so `publicKey` recomputes them.
  const methods = useMemo(() => {
    const requireConnected = () => {
      if (!publicKey) throw report(new WalletError('WalletNotConnectedError'), adapter);
    };
    const { signTransaction, signAllTransactions, signMessage, signIn } = adapter ?? {};
    const sendTransaction: WalletState['sendTransaction'] = async (transaction, connection, options) => {
      if (!adapter) throw report(new WalletError('WalletNotSelectedError'));
      requireConnected();
      return adapter.sendTransaction(transaction, connection, options);
    };
    const whenConnected = <Args extends unknown[], R>(method: (...args: Args) => Promise<R>) => {
      return async (...args: Args): Promise<R> => {
        requireConnected();
        return method(...args);
      };
    };
    return {
      sendTransaction,
      signTransaction: signTransaction && whenConnected(signTransaction),
      signAllTransactions: signAllTransactions && whenConnected(signAllTransactions),
      signMessage: signMessage && whenConnected(signMessage),
      signIn,
    };
  }, [adapter, publicKey, report]);

  const state: WalletState = {
    autoConnect,
    wallets,
    wallet,
    publicKey,
    connected,
    connecting,
    disconnecting,
    select,
    connect,
    disconnect,
    ...methods,
  };
  if (!isWalletContextState(state)) throw new TypeError('Unexpected Solana wallet');
  return state;
}
