import { NEAR_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { nearContract } from './contract.js';
import { NearSpokeService } from './NearSpokeService.js';

export const near: ChainEntry<'near'> = {
  marker: 'sodax:chain:near',
  connect: config => {
    const service = new NearSpokeService(config);
    return {
      services: { near: service },
      contracts: contractsFor(NEAR_CHAIN_KEYS, nearContract(service)),
    };
  },
};
