import type { StellarChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { StellarSpokeService } from './StellarSpokeService.js';

export const stellarContract = (service: StellarSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<StellarChainKey>;
