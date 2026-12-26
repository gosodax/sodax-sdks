import { getAddressFromPublicKey } from '@sodax/libs/stacks/core';
import type { StacksChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import { confirmByReceipt } from '../../shared/chain/confirmByReceipt.js';
import type { StacksSpokeService } from './StacksSpokeService.js';

export const stacksContract = (service: StacksSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: null,
    confirmBeforeRelay: confirmByReceipt(service),
    withdrawalLimits: null,
    simulationEncoding: null,
    // A raw Stacks caller passes the signer's public key, and the hub wallet derives from its mainnet address.
    rawSender: publicKey => getAddressFromPublicKey(publicKey, 'mainnet'),
  }) satisfies ChainContract<StacksChainKey>;
