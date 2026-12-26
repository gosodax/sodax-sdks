import { XRP_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { xrpContract } from './contract.js';
import { XrpSpokeService } from './XrpSpokeService.js';

export const xrp: ChainEntry<'xrp'> = {
  marker: 'sodax:chain:xrp',
  connect: config => {
    const service = new XrpSpokeService(config);
    return {
      services: { xrp: service },
      contracts: contractsFor(XRP_CHAIN_KEYS, xrpContract(service)),
    };
  },
};
