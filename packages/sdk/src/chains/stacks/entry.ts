import { STACKS_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { stacksContract } from './contract.js';
import { StacksSpokeService } from './StacksSpokeService.js';

export const stacks: ChainEntry<'stacks'> = {
  marker: 'sodax:chain:stacks',
  connect: config => {
    const service = new StacksSpokeService(config);
    return {
      services: { stacks: service },
      contracts: contractsFor(STACKS_CHAIN_KEYS, stacksContract(service)),
    };
  },
};
