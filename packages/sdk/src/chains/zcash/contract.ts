import type { ZcashChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { ZcashSpokeService } from './ZcashSpokeService.js';

export const zcashContract = (service: ZcashSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<ZcashChainKey>;
