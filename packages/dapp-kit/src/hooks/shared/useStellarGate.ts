import {
  ChainKeys,
  type ActivateStellarAccountResult,
  type GetWalletProviderType,
  type Result,
  type SpokeChainKey,
} from '@sodax/sdk';
import { resolveStellarGate, type StellarGateState } from '../../utils/stellarGate.js';
import { useActivateStellarAccount } from '../sponsoring/useActivateStellarAccount.js';
import { useStellarAccountStatus } from '../sponsoring/useStellarAccountStatus.js';
import { useEstablishTrustline } from './useEstablishTrustline.js';
import { useStellarDestinationCheck } from './useStellarDestinationCheck.js';

export interface UseStellarGateParams {
  dstChainKey: SpokeChainKey | undefined;
  token: string | undefined;
  amount: bigint | undefined;
  address: string | undefined;
  walletProvider: GetWalletProviderType<SpokeChainKey> | undefined;
}

export interface StellarGate extends StellarGateState {
  isChecking: boolean;
  /** Surface when `checkFailed` is true. */
  error: Error | undefined;
  retry: () => void;
  isActivating: boolean;
  isRequestingTrustline: boolean;
  /** Returns `undefined` when required inputs are missing. */
  activate: () => Promise<Result<ActivateStellarAccountResult> | undefined>;
  /** Returns `undefined` when required inputs are missing. */
  requestTrustline: () => Promise<Result<string> | undefined>;
}

/** Gates Stellar delivery on account activation, an authorized trustline with room, and enough spendable XLM to create one. */
export function useStellarGate({
  dstChainKey,
  token,
  amount,
  address,
  walletProvider,
}: UseStellarGateParams): StellarGate {
  const isStellarDestination = dstChainKey === ChainKeys.STELLAR_MAINNET;
  const stellarWalletProvider = walletProvider?.chainType === 'STELLAR' ? walletProvider : undefined;

  const gatedAddress = isStellarDestination ? address : undefined;

  // The SDK's own pre-signing check, so the gate cannot pass a recipient the swap is then refused for.
  const destinationCheck = useStellarDestinationCheck({
    params: { chainId: dstChainKey, token, address: gatedAddress, amount },
  });
  const readiness = destinationCheck.data;
  const statusCheck = useStellarAccountStatus({
    // Only a not-ready account needs its existence and spendable XLM, which a contract or muxed address has no answer for.
    params: { address: readiness?.ready === false ? gatedAddress : undefined },
  });
  const trustlineCheck = {
    isLoading: destinationCheck.isLoading,
    isError: destinationCheck.isError,
    data: readiness?.ready,
  };

  // Native XLM and exempt tokens are settled by the destination check, which still requires the account to exist.
  const state = resolveStellarGate(dstChainKey, {
    statusCheck,
    trustlineCheck,
    isNativeToken: false,
    trustlineUnauthorized: readiness?.ready === false && readiness.reason === 'trustline_unauthorized',
  });

  const { mutateAsyncSafe: activateAccount, isPending: isActivating } = useActivateStellarAccount();
  const { mutateAsyncSafe: establishTrustline, isPending: isRequestingTrustline } = useEstablishTrustline();

  const activate = async (): Promise<Result<ActivateStellarAccountResult> | undefined> => {
    if (!stellarWalletProvider || !address) return undefined;
    return activateAccount({ address, walletProvider: stellarWalletProvider });
  };

  const requestTrustline = async (): Promise<Result<string> | undefined> => {
    if (!stellarWalletProvider || !token || amount === undefined) return undefined;
    return establishTrustline({
      token,
      amount,
      srcChainKey: ChainKeys.STELLAR_MAINNET,
      walletProvider: stellarWalletProvider,
    });
  };

  const retry = (): void => {
    void destinationCheck.refetch();
    void statusCheck.refetch();
  };

  return {
    ...state,
    isChecking: destinationCheck.isLoading || statusCheck.isLoading,
    error: state.checkFailed ? (destinationCheck.error ?? statusCheck.error ?? undefined) : undefined,
    retry,
    isActivating,
    isRequestingTrustline,
    activate,
    requestTrustline,
  };
}
