import { BITCOIN_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { bitcoinContract } from './contract.js';
import { BitcoinSpokeService } from './BitcoinSpokeService.js';

export const bitcoin: ChainEntry<'bitcoin'> = {
  marker: 'sodax:chain:bitcoin',
  connect: config => {
    const service = new BitcoinSpokeService(config);
    return {
      services: { bitcoin: service },
      contracts: contractsFor(BITCOIN_CHAIN_KEYS, bitcoinContract(service)),
    };
  },
};
