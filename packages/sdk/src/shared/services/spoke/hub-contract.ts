import type { HubChainKey } from '@sodax/types';
import type { ChainContract } from '../../chain/ChainContract.js';
import type { ConfigService } from '../../config/ConfigService.js';
import type { EvmHubProvider } from '../../entities/EvmHubProvider.js';
import { erc20Approval } from '../erc-20/erc20Approval.js';
import type { SonicSpokeService } from './SonicSpokeService.js';

/** The hub's contract. Its gas estimate comes from the hub provider's own service, as it did before. */
export const hubContract = (
  service: SonicSpokeService,
  hubProvider: Pick<EvmHubProvider, 'service'>,
  config: ConfigService,
) =>
  ({
    service,
    operations: {
      estimateGas: params => hubProvider.service.estimateGas(params),
      getDeposit: params => service.getDeposit(params),
      getWalletBalance: params => service.getWalletBalance(params),
      getWalletBalances: params => service.getWalletBalances(params),
      waitForTransactionReceipt: params => service.waitForTransactionReceipt(params),
      deposit: params => service.deposit(params),
      sendMessage: params => service.sendMessage(params),
    },
    settlement: { via: 'hub' },
    approval: erc20Approval<HubChainKey>(config, {
      isAllowanceValid: params => service.isAllowanceValid(params),
      publicClient: () => service.publicClient,
      waitForTransactionReceipt: params => service.waitForTransactionReceipt(params),
      depositSpender: null,
      batch: null,
    }),
    confirmBeforeRelay: null,
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<HubChainKey>;
