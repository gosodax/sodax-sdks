import { SUI_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { suiContract } from './contract.js';
import { SuiSpokeService } from './SuiSpokeService.js';

export const sui: ChainEntry<'sui'> = {
  marker: 'sodax:chain:sui',
  connect: config => {
    const service = new SuiSpokeService(config);
    return {
      services: { sui: service },
      contracts: contractsFor(SUI_CHAIN_KEYS, suiContract(service)),
    };
  },
};
