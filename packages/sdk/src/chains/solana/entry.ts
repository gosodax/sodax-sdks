import { SOLANA_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { solanaContract } from './contract.js';
import { SolanaSpokeService } from './SolanaSpokeService.js';

export const solana: ChainEntry<'solana'> = {
  marker: 'sodax:chain:solana',
  connect: config => {
    const service = new SolanaSpokeService(config);
    return {
      services: { solana: service },
      contracts: contractsFor(SOLANA_CHAIN_KEYS, solanaContract(service, config.logger)),
    };
  },
};
