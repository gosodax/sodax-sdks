import type { SolanaChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { SolanaSpokeService } from './SolanaSpokeService.js';

export const solanaContract = (service: SolanaSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<SolanaChainKey>;
