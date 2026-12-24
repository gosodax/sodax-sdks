import type { BitcoinChainKey } from '@sodax/types';
import type { ChainContract } from '../../shared/chain/ChainContract.js';
import { invariant } from '../../shared/utils/tiny-invariant.js';
import type { BitcoinSpokeService } from './BitcoinSpokeService.js';
import type { WalletMode } from './btc-utils.js';

/** `walletMode` is not in the shared params, but the service reads it when an untyped caller adds it. */
const hasValidWalletMode = <P extends object>(params: P): params is P & { walletMode?: WalletMode } =>
  !('walletMode' in params) ||
  params.walletMode === undefined ||
  params.walletMode === 'USER' ||
  params.walletMode === 'TRADING';

export const bitcoinContract = (service: BitcoinSpokeService) =>
  ({
    service,
    operations: {
      estimateGas: params => service.estimateGas(params),
      getDeposit: params => service.getDeposit(params),
      getWalletBalance: params => service.getWalletBalance(params),
      getWalletBalances: params => service.getWalletBalances(params),
      waitForTransactionReceipt: params => service.waitForTransactionReceipt(params),
      deposit: params => service.deposit(params),
      sendMessage: async params => {
        invariant(hasValidWalletMode(params), '[BitcoinSpokeService.sendMessage] walletMode must be USER or TRADING');
        return service.sendMessage(params);
      },
    },
    settlement: { via: 'intentRelay' },
  }) satisfies ChainContract<BitcoinChainKey>;
