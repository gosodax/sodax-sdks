import type { BitcoinChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { BitcoinSpokeService } from './BitcoinSpokeService.js';

export const bitcoinContract = (service: BitcoinSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service, simulatesDeposit: true },
  }) satisfies ChainContract<BitcoinChainKey>;
