import { ChainKeys, EVM_SPOKE_ONLY_CHAIN_KEYS } from '@sodax/types';
import { contractsFor } from '../../shared/chain/ChainContract.js';
import type { ChainEntry } from '../../shared/chain/ChainEntry.js';
import { evmContract, monadContract } from './contract.js';
import { EvmSpokeService } from './EvmSpokeService.js';
import { HederaSpokeService } from './HederaSpokeService.js';
import { MonadSpokeService } from './MonadSpokeService.js';

export const evm: ChainEntry<'evm'> = {
  marker: 'sodax:chain:evm',
  connect: config => {
    const service = new EvmSpokeService(config);
    const monad = new MonadSpokeService(config);
    return {
      services: { evm: service, hedera: new HederaSpokeService(config, service), monad },
      contracts: {
        ...contractsFor(EVM_SPOKE_ONLY_CHAIN_KEYS, evmContract(service, config)),
        [ChainKeys.MONAD_MAINNET]: monadContract(monad),
      },
    };
  },
};
