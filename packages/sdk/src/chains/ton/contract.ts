import type { TonChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { TonSpokeService } from './TonSpokeService.js';

export const tonContract = (service: TonSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<TonChainKey>;
