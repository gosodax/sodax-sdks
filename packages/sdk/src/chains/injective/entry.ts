import { INJECTIVE_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import { chainEntry } from '../../shared/chain/ChainEntry.js';
import { injectiveContract } from './contract.js';
import { InjectiveSpokeService } from './InjectiveSpokeService.js';

export const injective = chainEntry<'injective'>({
  marker: 'sodax:chain:injective',
  connect: config => {
    const service = new InjectiveSpokeService(config);
    return {
      services: { injective: service },
      contracts: contractsFor(INJECTIVE_CHAIN_KEYS, injectiveContract(service)),
    };
  },
});
