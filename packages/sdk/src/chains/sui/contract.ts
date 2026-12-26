import type { SuiChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import { confirmByReceipt } from '../../shared/chain/confirmByReceipt.js';
import type { SuiSpokeService } from './SuiSpokeService.js';

export const suiContract = (service: SuiSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: null,
    confirmBeforeRelay: confirmByReceipt(service),
    withdrawalLimits: null,
    simulationEncoding: (token, assetManager) => service.encodeSimulationParams(token, assetManager),
    rawSender: null,
  }) satisfies ChainContract<SuiChainKey>;
