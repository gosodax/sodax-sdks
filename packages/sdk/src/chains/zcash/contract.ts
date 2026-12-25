import type { ZcashChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { ZcashSpokeService } from './ZcashSpokeService.js';

export const zcashContract = (service: ZcashSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
    approval: null,
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<ZcashChainKey>;
