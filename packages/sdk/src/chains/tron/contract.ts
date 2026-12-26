import type { TronChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { TronSpokeService } from './TronSpokeService.js';

export const tronContract = (service: TronSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
    approval: null,
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<TronChainKey>;
