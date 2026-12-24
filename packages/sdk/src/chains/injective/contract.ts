import type { InjectiveChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { InjectiveSpokeService } from './InjectiveSpokeService.js';

export const injectiveContract = (service: InjectiveSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<InjectiveChainKey>;
