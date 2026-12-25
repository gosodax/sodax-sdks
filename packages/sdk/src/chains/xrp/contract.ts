import type { XrpChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import type { XrpSpokeService } from './XrpSpokeService.js';

export const xrpContract = (service: XrpSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'mpcRelay', relay: service },
  }) satisfies ChainContract<XrpChainKey>;
