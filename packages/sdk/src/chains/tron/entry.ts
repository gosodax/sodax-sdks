import { TRON_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { tronContract } from './contract.js';
import { TronSpokeService } from './TronSpokeService.js';

export const tron: ChainEntry<'tron'> = {
  marker: 'sodax:chain:tron',
  connect: config => {
    const service = new TronSpokeService(config);
    return {
      services: { tron: service },
      contracts: contractsFor(TRON_CHAIN_KEYS, tronContract(service)),
    };
  },
};
