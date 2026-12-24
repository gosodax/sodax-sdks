import type { CardanoChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { CardanoSpokeService } from './CardanoSpokeService.js';

export const cardanoContract = (service: CardanoSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<CardanoChainKey>;
