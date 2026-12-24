import type { EvmSpokeOnlyChainKey, MonadChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { EvmSpokeService } from './EvmSpokeService.js';
import type { MonadSpokeService } from './MonadSpokeService.js';

export const evmContract = (service: EvmSpokeService) =>
  ({ service, operations: service, settlement: { via: 'intentRelay' } }) satisfies ChainContract<EvmSpokeOnlyChainKey>;

/** Monad signs like an EVM chain but settles through the MPC relay, with no spoke contracts. */
export const monadContract = (service: MonadSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<MonadChainKey>;
