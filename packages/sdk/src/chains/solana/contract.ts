import type { SolanaChainKey } from '@sodax/types';
import type { ChainContract, ConfirmBeforeRelay } from '../../shared/chain/ChainContract.js';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import type { SolanaSpokeService } from './SolanaSpokeService.js';

/** Lenient: a transaction Solana does not report yet is relayed anyway, since it can still land. */
const confirmLeniently =
  (service: SolanaSpokeService, logger: ConfigService['logger']): ConfirmBeforeRelay<SolanaChainKey> =>
  async params => {
    try {
      const result = await service.waitForTransactionReceipt(params);
      if (!result.ok || result.value.status !== 'success') {
        logger.warn(
          `Solana verifyTxHash failed: ${!result.ok ? result.error : 'error' in result.value ? result.value.error : 'unknown'}`,
        );
        logger.warn('Returning true to assume transaction exists on chain in future ');
      }
      return { ok: true, value: true };
    } catch (error) {
      return { ok: false, error };
    }
  };

export const solanaContract = (service: SolanaSpokeService, logger: ConfigService['logger']) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: null,
    confirmBeforeRelay: confirmLeniently(service, logger),
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<SolanaChainKey>;
