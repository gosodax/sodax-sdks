import { ZCASH_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { zcashContract } from './contract.js';
import { ZcashSpokeService } from './ZcashSpokeService.js';

export const zcash: ChainEntry<'zcash'> = {
  marker: 'sodax:chain:zcash',
  connect: config => {
    const service = new ZcashSpokeService(config);
    return {
      services: { zcash: service },
      contracts: contractsFor(ZCASH_CHAIN_KEYS, zcashContract(service)),
    };
  },
};
