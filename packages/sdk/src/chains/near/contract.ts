import type { NearChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { NearSpokeService } from './NearSpokeService.js';

export const nearContract = (service: NearSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<NearChainKey>;
