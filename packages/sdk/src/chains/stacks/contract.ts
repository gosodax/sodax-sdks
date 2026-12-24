import type { StacksChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { StacksSpokeService } from './StacksSpokeService.js';

export const stacksContract = (service: StacksSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<StacksChainKey>;
