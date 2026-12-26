import { ChainKeys, isListedChainKey, Sodax } from '@sodax/sdk';

// What every app carries: an instance that lists no chain type and no feature still has the hub.
const sodax = new Sodax({ chains: {}, features: {} });

globalThis.fixture = {
  started: isListedChainKey(sodax, ChainKeys.SONIC_MAINNET) && !isListedChainKey(sodax, ChainKeys.BSC_MAINNET),
};
