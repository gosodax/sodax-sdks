import type { TronChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { TronSpokeService } from './TronSpokeService.js';

export const tronContract = (service: TronSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<TronChainKey>;
