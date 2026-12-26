import type { EvmSpokeOnlyChainKey, MonadChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import { erc20Approval } from '../../shared/services/erc-20/erc20Approval.js';
import { confirmApprovalBatch, offersAtomicBatch, sendApprovalBatch } from '../../shared/utils/approvalBatch.js';
import type { EvmSpokeService } from './EvmSpokeService.js';
import type { MonadSpokeService } from './MonadSpokeService.js';

export const evmContract = (service: EvmSpokeService, config: ConfigService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: erc20Approval<EvmSpokeOnlyChainKey>(config, {
      isAllowanceValid: params => service.isAllowanceValid(params),
      publicClient: chainKey => service.getPublicClient(chainKey),
      waitForTransactionReceipt: params => service.waitForTransactionReceipt(params),
      depositSpender: chainKey => config.getChainConfig(chainKey).addresses.assetManager,
      batch: {
        isOffered: offersAtomicBatch,
        send: ({ chainKey, grant: { resetTx, approveTx }, deposit, ...batch }) =>
          sendApprovalBatch({
            ...batch,
            srcChainKey: chainKey,
            txs: resetTx ? [resetTx, approveTx, deposit] : [approveTx, deposit],
          }),
        confirm: confirmApprovalBatch,
      },
    }),
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<EvmSpokeOnlyChainKey>;

/** Monad signs like an EVM chain but settles through the MPC relay, with no spoke contracts. */
export const monadContract = (service: MonadSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
    approval: null,
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<MonadChainKey>;
