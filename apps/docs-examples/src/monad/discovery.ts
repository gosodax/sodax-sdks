// #region discovery
import { ChainKeys, Sodax } from '@sodax/sdk';

const sodax = new Sodax();

// Swappable assets on Monad
const swapTokens = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.MONAD_MAINNET);

// Money market assets on Monad
const mmTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.MONAD_MAINNET);
// #endregion discovery

console.log(swapTokens, mmTokens);
