import {
  ChainKeys,
  SOLVED_PAYOUT_HEADROOM_FACTOR,
  isAuthFailure,
  summarizeSwapStatus,
  type CreateIntentParams,
  type GetWalletProviderType,
  type Result,
  type SpokeChainKey,
  type SwapApprovalStrategy,
  type SwapExtras,
  type SwapWithApprovalResponse,
} from '@sodax/sdk';
import { useIsFetching, type UseQueryResult } from '@tanstack/react-query';
import { useRef } from 'react';
import { switchWalletToHedera } from '../../utils/hederaGate.js';
import { resolveSwapLifecycle, toSwapAttempt, type SwapLifecycleState } from '../../utils/swapLifecycle.js';
import { useNearStorageGate, type NearStorageGate } from '../shared/useNearStorageGate.js';
import { useStellarGate, type StellarGate } from '../shared/useStellarGate.js';
import { useXrpGate, type XrpGate } from '../shared/useXrpGate.js';
import { useHederaGate, type HederaGate } from '../shared/useHederaGate.js';
import type { MutationHookOptions } from '../shared/types.js';
import type { SafeUseMutationResult } from '../shared/useSafeMutation.js';
import { useDetailedStatus, type UseDetailedStatusResult } from './useDetailedStatus.js';
import { useSwapApprovalStrategy } from './useSwapApprovalStrategy.js';
import { useSwapWithApproval, type UseSwapWithApprovalVars } from './useSwapWithApproval.js';

export type { SwapLifecycleState, SwapSetupReason } from '../../utils/swapLifecycle.js';

export type UseSwapLifecycleParams<K extends SpokeChainKey = SpokeChainKey> = {
  /**
   * Changing it starts a new lifecycle once the current swap is done; one that may still land holds until `reset()`.
   * A `0n` `minOutputAmount` accepts any fill, so do not send one.
   */
  intentParams: CreateIntentParams<K> | undefined;
  srcWalletProvider: GetWalletProviderType<K> | undefined;
  /** For the Stellar, NEAR, XRPL and Hedera setup actions; must control `intentParams.dstAddress`, which the gates check. */
  dstWalletProvider: GetWalletProviderType<SpokeChainKey> | undefined;
  /** Source-chain switching, e.g. `useEvmSwitchChain` from `@sodax/wallet-sdk-react`. */
  chainSwitch?: { isWrongChain: boolean; switchChain: () => void | Promise<void> };
  /**
   * Destination-chain switching: the Hedera association is sent from Hedera, so a wallet on another
   * chain must switch first (e.g. `useEvmSwitchChain({ xChainId: intentParams.dstChainKey })`).
   * The source `chainSwitch` brings it back before the swap. Without it, a wallet provider that exposes
   * `getChainId` and `switchChain` switches itself on the first `next()`.
   */
  dstChainSwitch?: { isWrongChain: boolean; switchChain: () => void | Promise<void> };
  /** An app-owned prerequisite that must hold before swapping (e.g. a Bitcoin trading-wallet setup). */
  externalBlocked?: boolean;
  /** `false` approves separately instead of asking a `'ready'` wallet to upgrade the account. Defaults to `true`. */
  allowAccountUpgrade?: boolean;
  extras?: SwapExtras<K>;
  timeout?: number;
  mutationOptions?: MutationHookOptions<SwapWithApprovalResponse, UseSwapWithApprovalVars<K>>;
};

export type SwapLifecycle<K extends SpokeChainKey = SpokeChainKey> = {
  state: SwapLifecycleState;
  /** The error behind `failed`, `unconfirmed` or a `pending` with one. Setup-action failures come back from `next()`. */
  error: Error | undefined;
  /**
   * Does what the current state needs (switch chain, setup step, swap, re-check an `unconfirmed` batch without resending, restart).
   * No-op while waiting or while a previous call is still running.
   */
  next: () => Promise<Result<unknown> | undefined>;
  /** Stops tracking the current swap; cancels nothing on-chain and is a no-op while the swap call is in flight. */
  reset: () => void;
  // Escape hatches: the composed hooks, for UIs that need more than `state`.
  approvalStrategy: UseQueryResult<SwapApprovalStrategy, Error>;
  swap: SafeUseMutationResult<SwapWithApprovalResponse, Error, UseSwapWithApprovalVars<K>>;
  status: UseQueryResult<UseDetailedStatusResult>;
  stellar: StellarGate;
  nearStorage: NearStorageGate;
  /** `blockedReason` names why an XRPL destination cannot receive when the state is `xrpBlocked`. */
  xrp: XrpGate;
  /** `blockedReason` names why a Hedera destination cannot receive when the state is `hederaBlocked`. */
  hedera: HederaGate;
};

/**
 * Composes approval, destination setup gates (including the Hedera token association), chain switching, swap and status
 * into one `state` plus a `next()` action. Wallet-layer concerns are passed in because dapp-kit does not depend on the
 * wallet packages.
 */
export function useSwapLifecycle<K extends SpokeChainKey = SpokeChainKey>({
  intentParams,
  srcWalletProvider,
  dstWalletProvider,
  chainSwitch,
  dstChainSwitch,
  externalBlocked = false,
  allowAccountUpgrade,
  extras,
  timeout,
  mutationOptions,
}: UseSwapLifecycleParams<K>): SwapLifecycle<K> {
  const approvalStrategy = useSwapApprovalStrategy<K>({
    params: { payload: intentParams, walletProvider: srcWalletProvider, allowAccountUpgrade },
  });
  const swap = useSwapWithApproval<K>({ mutationOptions });
  const stellar = useStellarGate({
    dstChainKey: intentParams?.dstChainKey,
    token: intentParams?.outputToken,
    // Sized as the SDK's check before signing; a 0n minimum still asks for one unit, since a trustline request needs one.
    amount:
      intentParams &&
      (intentParams.minOutputAmount > 0n ? intentParams.minOutputAmount : 1n) * SOLVED_PAYOUT_HEADROOM_FACTOR,
    address: intentParams?.dstAddress,
    walletProvider: dstWalletProvider,
  });
  const nearStorage = useNearStorageGate({
    dstChainKey: intentParams?.dstChainKey,
    token: intentParams?.outputToken,
    accountId: intentParams?.dstAddress,
    walletProvider: dstWalletProvider,
  });

  const xrp = useXrpGate({
    dstChainKey: intentParams?.dstChainKey,
    token: intentParams?.outputToken,
    address: intentParams?.dstAddress,
    // Sized as the SDK's check before signing sizes it, so the gate never passes a swap the SDK then refuses.
    amount: intentParams?.minOutputAmount,
    maxAmount: intentParams && intentParams.minOutputAmount * SOLVED_PAYOUT_HEADROOM_FACTOR,
    walletProvider: dstWalletProvider,
  });

  const hedera = useHederaGate({
    dstChainKey: intentParams?.dstChainKey,
    token: intentParams?.outputToken,
    address: intentParams?.dstAddress,
    walletProvider: dstWalletProvider,
  });

  // The setup mutations invalidate these checks without awaiting the refetch, so a stale "needs setup"
  // outlives the tx by one read.
  const fetchingSetupChecks =
    useIsFetching({ queryKey: ['sponsoring', 'stellarAccountStatus'] }) +
    useIsFetching({ queryKey: ['shared', 'stellarDestinationCheck'] }) +
    useIsFetching({ queryKey: ['shared', 'nearStorageCheck'] }) +
    useIsFetching({ queryKey: ['shared', 'xrpDestinationCheck'] }) +
    useIsFetching({ queryKey: ['shared', 'xrpTrustlineReserveCheck'] }) +
    useIsFetching({ queryKey: ['shared', 'hederaDestinationCheck'] });

  const attempt = toSwapAttempt(swap, intentParams);
  const broadcast = attempt.phase === 'broadcast' ? attempt : undefined;
  const statusBySourceTx = useDetailedStatus({
    params: { srcChainKey: broadcast?.srcChainKey, srcTxHash: broadcast?.srcTxHash },
  });
  // A source tx several users share can answer with another user's swap; then this swap's own hub tx is read instead.
  const ownHubTx = broadcast && swap.data?.intentDeliveryInfo.dstTxHash;
  const isShared = !!ownHubTx && isOtherHubTx(statusBySourceTx.data, ownHubTx);
  const statusByHubTx = useDetailedStatus({
    params: {
      srcChainKey: isShared ? ChainKeys.SONIC_MAINNET : undefined,
      srcTxHash: isShared ? ownHubTx : undefined,
    },
  });
  const status = isShared ? statusByHubTx : statusBySourceTx;

  const hederaWrongChain = hedera.needsAssociation && !hedera.blockedReason && !!dstChainSwitch?.isWrongChain;
  const state = resolveSwapLifecycle({
    attempt,
    status: status.data?.ok ? summarizeSwapStatus(status.data.value) : undefined,
    statusError: status.data && !status.data.ok && isAuthFailure(status.data.error) ? status.data.error : undefined,
    hasInputs: !!intentParams && !!srcWalletProvider,
    stellar,
    nearStorage,
    xrp,
    hedera,
    externalBlocked,
    hederaWrongChain,
    setupBusy:
      stellar.isActivating ||
      stellar.isRequestingTrustline ||
      nearStorage.isRegistering ||
      xrp.isRequestingTrustline ||
      hedera.isRequestingAssociation ||
      fetchingSetupChecks > 0,
    isWrongChain: chainSwitch?.isWrongChain ?? false,
    strategy: { data: approvalStrategy.data, error: approvalStrategy.error },
  });

  const reset = (): void => {
    // Resetting mid-call would detach the observer and re-enable the button while the swap still runs.
    if (swap.isPending) return;
    swap.reset();
    void approvalStrategy.refetch();
  };

  const act = async (): Promise<Result<unknown> | undefined> => {
    switch (state.kind) {
      case 'needsChainSwitch':
        await (hederaWrongChain ? dstChainSwitch : chainSwitch)?.switchChain();
        return undefined;
      case 'needsSetup':
        if (state.reason === 'stellarActivation') return stellar.activate();
        if (state.reason === 'stellarTrustline') return stellar.requestTrustline();
        if (state.reason === 'nearStorage') return nearStorage.registerStorage();
        if (state.reason === 'stellarCheckFailed') stellar.retry();
        if (state.reason === 'nearStorageCheckFailed') nearStorage.retry();
        if (state.reason === 'xrpTrustline') return xrp.requestTrustline();
        if (state.reason === 'xrpCheckFailed') xrp.retry();
        if (state.reason === 'hederaAssociation') {
          // Without `dstChainSwitch`, the wallet moves itself to Hedera. A client stays bound to the chain it was
          // built for, so the association is sent on the next call, from the re-created provider.
          if (!dstChainSwitch) {
            const switched = await switchWalletToHedera(dstWalletProvider);
            if (switched) return switched.ok ? undefined : switched;
          }
          return hedera.requestAssociation();
        }
        if (state.reason === 'hederaCheckFailed') hedera.retry();
        // `stellarFunding`, `stellarBlocked`, `xrpFunding`, `xrpBlocked`, `hederaBlocked` and `external` are for the app to resolve.
        return undefined;
      case 'ready':
        if (!intentParams || !srcWalletProvider) return undefined;
        return swap.mutateAsyncSafe({
          params: intentParams,
          walletProvider: srcWalletProvider,
          allowAccountUpgrade,
          extras,
          timeout,
        });
      // Sending it again could swap twice, so this only waits for the batch the wallet already holds.
      case 'unconfirmed':
        if (!swap.variables) return undefined;
        return swap.mutateAsyncSafe({
          ...swap.variables,
          resumeBatchId: state.batchId,
          resumeBatchCallCount: state.callCount,
        });
      case 'settled':
      case 'failed':
        reset();
        return undefined;
      default:
        return undefined;
    }
  };

  // Two calls before React re-renders would both see `ready` and swap twice.
  const acting = useRef(false);
  const next = async (): Promise<Result<unknown> | undefined> => {
    if (acting.current) return undefined;
    acting.current = true;
    try {
      return await act();
    } finally {
      acting.current = false;
    }
  };

  return {
    state,
    error:
      state.kind === 'failed' || state.kind === 'unconfirmed' || state.kind === 'pending' ? state.error : undefined,
    next,
    reset,
    approvalStrategy,
    swap,
    status,
    stellar,
    nearStorage,
    xrp,
    hedera,
  };
}

/** Whether a status answer names a hub tx that is not `ownHubTx`; an answer that names none yet is not another's. */
function isOtherHubTx(status: UseDetailedStatusResult, ownHubTx: string): boolean {
  const hubTx = status?.ok ? summarizeSwapStatus(status.value).hubTxHash : undefined;
  return hubTx !== undefined && hubTx.toLowerCase() !== ownHubTx.toLowerCase();
}
