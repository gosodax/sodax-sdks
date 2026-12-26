import { TON_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { tonContract } from './contract.js';
import { TonSpokeService } from './TonSpokeService.js';

export const ton: ChainEntry<'ton'> = {
  marker: 'sodax:chain:ton',
  connect: config => {
    const service = new TonSpokeService(config);
    return {
      services: { ton: service },
      contracts: contractsFor(TON_CHAIN_KEYS, tonContract(service)),
    };
  },
};
