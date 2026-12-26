import { CARDANO_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { cardanoContract } from './contract.js';
import { CardanoSpokeService } from './CardanoSpokeService.js';

export const cardano: ChainEntry<'cardano'> = {
  marker: 'sodax:chain:cardano',
  connect: config => {
    const service = new CardanoSpokeService(config);
    return {
      services: { cardano: service },
      contracts: contractsFor(CARDANO_CHAIN_KEYS, cardanoContract(service)),
    };
  },
};
