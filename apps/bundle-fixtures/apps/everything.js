import { ChainKeys, isListedChainKey, Sodax } from '@sodax/sdk';
import { chains, features } from '@sodax/sdk/all';

const sodax = new Sodax({ chains, features });

globalThis.fixture = {
  started: isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET) && typeof sodax.moneyMarket.supply === 'function',
};
