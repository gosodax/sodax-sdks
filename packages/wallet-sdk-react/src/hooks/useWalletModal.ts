import { useCallback, useRef } from 'react';
import type { ChainType } from '@sodax/types';
import type { XConnector } from '@/core/XConnector.js';
import type { XAccount, XConnection } from '@/types/index.js';
import { useWalletModalStore, type WalletModalState } from '@/useWalletModalStore.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { useXConnect } from './useXConnect.js';

const DEFAULT_HYDRATION_TIMEOUT_MS = 5_000;

/**
 * Resolves with the account a Hydrator publishes for this connector, or `undefined` on timeout. Matches on
 * `xConnectorId`: a previous wallet's leftover connection would also satisfy an address check.
 */
function waitForXConnection(
  chainType: ChainType,
  expectedConnectorId: string,
  timeoutMs = DEFAULT_HYDRATION_TIMEOUT_MS,
): Promise<XAccount | undefined> {
  return new Promise(resolve => {
    let settled = false;
    const matches = (connection: XConnection | undefined): boolean =>
      connection?.xConnectorId === expectedConnectorId && !!connection?.xAccount?.address;

    const finish = (account: XAccount | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(account);
    };

    const timer = setTimeout(() => finish(undefined), timeoutMs);

    const unsubscribe = useXWalletStore.subscribe(state => {
      const connection = state.xConnections[chainType];
      if (matches(connection)) finish(connection?.xAccount);
    });

    const initial = useXWalletStore.getState().xConnections[chainType];
    if (matches(initial)) finish(initial?.xAccount);
  });
}

export type { WalletModalState };

export type UseWalletModalOptions = {
  /** Fires once after a successful connect, for app side effects such as registration, terms of service or routing. */
  onConnected?: (chainType: ChainType, account: XAccount) => void | Promise<void>;
  /**
   * How long (ms) to wait for the picked wallet's account on provider-managed chains (EVM, Solana, Sui); other chains
   * return it directly. Raise it for slow wallets.
   *
   * @default 5000
   */
  hydrationTimeoutMs?: number;
};

/**
 * WalletConnect opens wagmi's own QR modal while `state.kind` stays `'connecting'`. To avoid stacked dialogs, hide
 * yours when `state.connector.id === 'walletConnect'`.
 */

export type UseWalletModalResult = {
  /** Switch on `state.kind` for type-narrowed fields. */
  state: WalletModalState;
  /** `closed → chainSelect`; no-op if already open. */
  open: () => void;
  close: () => void;
  /** walletSelect → chainSelect; connecting/error → walletSelect (same chain); success → closed; otherwise a no-op. */
  back: () => void;
  selectChain: (chainType: ChainType) => void;
  /**
   * Never throws; dedupes repeat clicks on one connector. Leaving `connecting` drops the late result, but a wallet that
   * was already approved stays connected: call `useXDisconnect` to roll back.
   */
  selectWallet: (connector: XConnector) => Promise<XAccount | undefined>;
  /** Re-runs the last `selectWallet` from an `error` state. No-op otherwise. */
  retry: () => Promise<XAccount | undefined>;
};

/**
 * Headless wallet-modal lifecycle, shared by every component that calls it: `closed → chainSelect → walletSelect →
 * connecting → success | error`. Pair it with any dialog UI.
 *
 * @example
 * const modal = useWalletModal({
 *   onConnected: async (chainType, account) => {
 *     // App-specific side effect (e.g. terms-of-service check)
 *     await registerIfNew(chainType, account.address);
 *   },
 * });
 *
 * switch (modal.state.kind) {
 *   case 'closed':       return <button onClick={modal.open}>Connect</button>;
 *   case 'chainSelect':  return <ChainList onPick={modal.selectChain} onBack={modal.close} />;
 *   case 'walletSelect': return <WalletList chainType={modal.state.chainType} onPick={modal.selectWallet} onBack={modal.back} />;
 *   case 'connecting':   return <Spinner connector={modal.state.connector} />;
 *   case 'success':      return null; // onConnected fired; consumer can call modal.close()
 *   case 'error':        return <ErrorView error={modal.state.error} onRetry={modal.retry} onBack={modal.back} />;
 * }
 */
export function useWalletModal({ onConnected, hydrationTimeoutMs }: UseWalletModalOptions = {}): UseWalletModalResult {
  const state = useWalletModalStore(s => s.walletModal);
  const open = useWalletModalStore(s => s.open);
  const close = useWalletModalStore(s => s.close);
  const back = useWalletModalStore(s => s.back);
  const selectChain = useWalletModalStore(s => s.selectChain);
  const setConnecting = useWalletModalStore(s => s.setConnecting);
  const setSuccess = useWalletModalStore(s => s.setSuccess);
  const setError = useWalletModalStore(s => s.setError);

  const { mutateAsync: connect } = useXConnect();

  // Dedupes calls for the same connector; a different one starts a new attempt and `isStillCurrent` drops the old.
  const inFlightRef = useRef<{ connector: XConnector; promise: Promise<XAccount | undefined> } | null>(null);

  const selectWallet = useCallback(
    async (connector: XConnector): Promise<XAccount | undefined> => {
      if (inFlightRef.current?.connector === connector) {
        return inFlightRef.current.promise;
      }

      // Some connectors open the install page inside `connect()`, which hides the error and leaves the modal in
      // `connecting`.
      if (!connector.isInstalled) {
        const installHint = connector.installUrl ? ' Install the extension and reload the page.' : '';
        setError(connector.xChainType, connector, new Error(`${connector.name} is not installed.${installHint}`));
        return undefined;
      }

      // Reads the store, not the React snapshot, to see a `back()`, `close()` or other wallet picked while connecting.
      const isStillCurrent = (): boolean => {
        const current = useWalletModalStore.getState().walletModal;
        return current.kind === 'connecting' && current.connector === connector;
      };

      const promise = (async (): Promise<XAccount | undefined> => {
        setConnecting(connector.xChainType, connector);
        try {
          // Provider-managed chains (EVM, Solana, Sui) resolve with `undefined`; their Hydrator publishes the account.
          const direct = await connect(connector);
          if (!isStillCurrent()) return undefined;

          const account = direct?.address
            ? direct
            : await waitForXConnection(connector.xChainType, connector.id, hydrationTimeoutMs);
          if (!isStillCurrent()) return undefined;

          if (account?.address) {
            setSuccess(connector.xChainType, connector, account);
            // The wallet is connected and persisted by now, so a throwing callback must not turn success into an error.
            try {
              await onConnected?.(connector.xChainType, account);
            } catch (callbackError) {
              console.error('[useWalletModal] onConnected threw — connection is still successful:', callbackError);
            }
            return account;
          }

          setError(
            connector.xChainType,
            connector,
            new Error('Connection did not complete. Did you close the wallet popup?'),
          );
          return undefined;
        } catch (raw) {
          if (!isStillCurrent()) return undefined;
          const error = raw instanceof Error ? raw : new Error(String(raw));
          setError(connector.xChainType, connector, error);
          return undefined;
        } finally {
          // Another `selectWallet` may own the slot by now.
          if (inFlightRef.current?.connector === connector) {
            inFlightRef.current = null;
          }
        }
      })();

      inFlightRef.current = { connector, promise };
      return promise;
    },
    [connect, onConnected, hydrationTimeoutMs, setConnecting, setError, setSuccess],
  );

  const retry = useCallback(async (): Promise<XAccount | undefined> => {
    if (state.kind !== 'error') return undefined;
    return selectWallet(state.connector);
  }, [state, selectWallet]);

  return { state, open, close, back, selectChain, selectWallet, retry };
}
