import type {
  Address,
  EvmChainKey,
  EvmSpokeOnlyChainKey,
  Hex,
  HubChainKey,
  Result,
  TxReturnType,
  WalletProviderSlot,
} from '@sodax/types';
import { invariant } from '../../utils/tiny-invariant.js';
import { isAddress, type PublicClient } from 'viem';
import type { ApprovalBatch, ApprovalRequest } from '../../chain/ChainContract.js';
import { assertSignerFor } from '../../chain/signer.js';
import type { ConfigService } from '../../config/ConfigService.js';
import { isEvmWalletProviderType } from '../../guards.js';
import type { ApprovalTxs, WaitForTxReceiptParams } from '../../types/spoke-types.js';
import { getEvmViemChain } from '../../utils/constant-utils.js';
import { type Erc20ApprovalPlan, type Erc20IsAllowanceParams, Erc20Service } from './Erc20Service.js';

/** What an ERC-20 grant needs from its chain. The hub and the EVM spokes each give their own. */
export type Erc20Chain<K extends EvmChainKey> = {
  readonly isAllowanceValid: (
    params: Omit<Erc20IsAllowanceParams<K>, 'publicClient' | 'nativeToken'>,
  ) => Promise<Result<boolean>>;
  readonly publicClient: (chainKey: K) => PublicClient;
  readonly waitForTransactionReceipt: (params: WaitForTxReceiptParams<K>) => Promise<Result<{ status: string }>>;
  /** The contract that takes the chain's deposits. The hub has none, so every grant on it names its spender. */
  readonly depositSpender: ((chainKey: K) => Address) | null;
  readonly batch: ApprovalBatch<K> | null;
};

/** The ERC-20 allowance as a chain's `approval` answer, in the transaction types every EVM chain shares. */
export type Erc20Approval<K extends EvmChainKey> = {
  readonly gates: 'deposit';
  readonly isToken: (token: string) => boolean;
  readonly isGranted: (request: ApprovalRequest<K>) => Promise<Result<boolean>>;
  readonly grant: <Raw extends boolean>(
    request: ApprovalRequest<K>,
    signer: WalletProviderSlot<EvmChainKey, Raw>,
  ) => Promise<Result<TxReturnType<EvmChainKey, Raw>>>;
  readonly buildGrantTxs: (request: ApprovalRequest<K>) => Promise<Result<ApprovalTxs<EvmChainKey>>>;
  readonly batch: ApprovalBatch<K> | null;
};

/**
 * An allowance for the spender that takes a deposit. A TetherToken-lineage token refuses to change a non-zero
 * allowance, so a stale one is cleared first: two transactions, and the second is valid only once the first is mined.
 */
export function erc20Approval<K extends HubChainKey | EvmSpokeOnlyChainKey>(
  config: ConfigService,
  chain: Erc20Chain<K>,
): Erc20Approval<K> {
  const nativeTokenOf = (chainKey: K) => config.getChainConfig(chainKey).nativeToken;
  const spenderOf = (request: ApprovalRequest<K>) => request.spender ?? chain.depositSpender?.(request.chainKey);

  const allowanceOf = (request: ApprovalRequest<K>) => {
    const spender = spenderOf(request);
    invariant(spender, `A grant on ${request.chainKey} names its spender: no contract takes its deposits`);
    return { token: request.token as Address, from: request.owner as Address, spender, amount: request.amount };
  };

  const planOf = async (request: ApprovalRequest<K>, caller: 'approve' | 'buildApproveTxs') => {
    const { token, from, spender, amount } = allowanceOf(request);
    const plan = await Erc20Service.planApproval({
      token,
      owner: from,
      spender,
      amount,
      nativeToken: nativeTokenOf(request.chainKey) as Address,
      publicClient: chain.publicClient(request.chainKey),
    });
    logNoteworthyPlan(config, caller, request, plan);
    return plan;
  };

  const isMined = async (txHash: Hex, chainKey: K): Promise<boolean> => {
    try {
      const { pollingIntervalMs, maxTimeoutMs } = config.sodaxConfig.chains[chainKey].pollingConfig;
      const receipt = await chain.waitForTransactionReceipt({ pollingIntervalMs, maxTimeoutMs, txHash, chainKey });
      return receipt.ok && receipt.value.status === 'success';
    } catch {
      return false;
    }
  };

  return {
    gates: 'deposit',
    batch: chain.batch,
    isToken: token => isAddress(token),

    isGranted: async request => {
      try {
        // The native token needs no allowance, so a request for it is granted even where no spender is known.
        const isNative = request.token.toLowerCase() === nativeTokenOf(request.chainKey).toLowerCase();
        if (isNative && spenderOf(request) === undefined) return { ok: true, value: true };
        const { token, from: owner, spender, amount } = allowanceOf(request);
        return await chain.isAllowanceValid({ token, amount, owner, spender, chainKey: request.chainKey });
      } catch (error) {
        return { ok: false, error };
      }
    },

    grant: async <Raw extends boolean>(request: ApprovalRequest<K>, signer: WalletProviderSlot<EvmChainKey, Raw>) => {
      try {
        assertSignerFor(request.chainKey, signer.walletProvider);
        const allowance = allowanceOf(request);
        // A plan of two transactions cannot be one unsigned `tx`; `buildGrantTxs` returns the whole plan.
        if (signer.raw) return { ok: true, value: await Erc20Service.approve<Raw>({ ...signer, ...allowance }) };

        const { walletProvider } = signer;
        invariant(
          walletProvider !== undefined && isEvmWalletProviderType(walletProvider),
          '[SpokeService.approve] Expected an EVM wallet provider for a signed approval',
        );
        const plan = await planOf(request, 'approve');
        // Both legs name the chain: an approval must not be broadcast on another EVM network.
        const expectedChainId = getEvmViemChain(request.chainKey).id;

        if (plan.resetAmount !== undefined) {
          const reset = {
            ...allowance,
            amount: plan.resetAmount,
            raw: false,
            walletProvider,
            expectedChainId,
          } as const;
          const resetHash = await Erc20Service.approve<false>(reset);
          // The approve is certain to revert until the reset is on-chain, so stop rather than pay for it.
          if (!(await isMined(resetHash, request.chainKey))) {
            return {
              ok: false,
              error: new Error(
                `[SpokeService.approve] allowance reset transaction ${resetHash} did not confirm. Retry the approval — once the reset has landed it takes a single transaction.`,
              ),
            };
          }
        }

        const approve = { ...signer, ...allowance, amount: plan.approveAmount, raw: false, expectedChainId };
        return { ok: true, value: await Erc20Service.approve<Raw>(approve) };
      } catch (error) {
        return { ok: false, error };
      }
    },

    buildGrantTxs: async request => {
      try {
        const allowance = allowanceOf(request);
        const plan = await planOf(request, 'buildApproveTxs');
        // Encoding only: the unsigned path of `Erc20Service.approve` does no I/O.
        const encode = (amount: bigint) => Erc20Service.approve<true>({ ...allowance, amount, raw: true });
        // Encoded in broadcast order so the code reads the way the caller must act.
        const resetTx = plan.resetAmount === undefined ? undefined : await encode(plan.resetAmount);
        const approveTx = await encode(plan.approveAmount);
        return { ok: true, value: resetTx === undefined ? { approveTx } : { resetTx, approveTx } };
      } catch (error) {
        return { ok: false, error };
      }
    },
  };
}

/** Logs only a plan with an extra transaction to sign or an inconclusive probe; an ordinary single approve is silent. */
function logNoteworthyPlan(
  config: ConfigService,
  caller: 'approve' | 'buildApproveTxs',
  { chainKey, token }: ApprovalRequest<EvmChainKey>,
  plan: Erc20ApprovalPlan,
): void {
  const needsReset = plan.resetAmount !== undefined;
  if (!needsReset && plan.reason !== 'reset-not-viable' && plan.reason !== 'allowance-read-failed') return;
  config.logger.debug(`[SpokeService.${caller}] approval plan`, { chainKey, token, needsReset, reason: plan.reason });
}
