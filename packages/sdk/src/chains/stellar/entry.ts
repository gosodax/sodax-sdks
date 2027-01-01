import { STELLAR_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import { chainEntry } from '../../shared/chain/ChainEntry.js';
import { stellarContract } from './contract.js';
import { StellarSpokeService } from './StellarSpokeService.js';

export const stellar = chainEntry<'stellar'>({
  marker: 'sodax:chain:stellar',
  connect: config => {
    const service = new StellarSpokeService(config);
    return {
      services: { stellar: service },
      contracts: contractsFor(STELLAR_CHAIN_KEYS, stellarContract(service)),
    };
  },
});
