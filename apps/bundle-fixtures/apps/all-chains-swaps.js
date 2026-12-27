import { ChainKeys, isListedChainKey, Sodax } from '@sodax/sdk';
import { chains } from '@sodax/sdk/all';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({ chains, features: { swaps } });

globalThis.fixture = {
  started: isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET) && typeof sodax.swaps.createIntent === 'function',
};
