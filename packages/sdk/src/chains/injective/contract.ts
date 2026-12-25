import type { InjectiveChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { InjectiveSpokeService } from './InjectiveSpokeService.js';

export const injectiveContract = (service: InjectiveSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: null,
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<InjectiveChainKey>;
