import type { SuiChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { SuiSpokeService } from './SuiSpokeService.js';

export const suiContract = (service: SuiSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<SuiChainKey>;
