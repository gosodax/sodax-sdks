import type { NearChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import { confirmByReceipt } from '../../shared/chain/confirmByReceipt.js';
import type { NearSpokeService } from './NearSpokeService.js';

export const nearContract = (service: NearSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: null,
    confirmBeforeRelay: confirmByReceipt(service),
    withdrawalLimits: service,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<NearChainKey>;
