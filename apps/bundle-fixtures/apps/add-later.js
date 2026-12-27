import { ChainKeys, isListedChainKey, Sodax } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({ chains: { evm }, features: { swaps } });

globalThis.fixture = {
  started: isListedChainKey(sodax, ChainKeys.BSC_MAINNET) && !isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET),
  /** Loads one more chain type and one more feature, and creates the instance that lists them too. */
  async addLater() {
    const [{ solana }, { moneyMarket }] = await Promise.all([
      import('@sodax/sdk/chains/solana'),
      import('@sodax/sdk/features/moneyMarket'),
    ]);
    const next = new Sodax({ chains: { evm, solana }, features: { swaps, moneyMarket } });
    return isListedChainKey(next, ChainKeys.SOLANA_MAINNET) && typeof next.moneyMarket.supply === 'function';
  },
};
