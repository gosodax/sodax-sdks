// #region discover
import { ChainKeys, Sodax } from '@sodax/sdk';

const sodax = new Sodax();

// Swappable assets on Zcash
const swapTokens = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.ZCASH_MAINNET);

// Money market assets on Zcash
const mmTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.ZCASH_MAINNET);
// #endregion discover

// #region find-tokens
// find() returns XToken | undefined, so narrow before using the address
const bySymbol = <T extends { symbol: string }>(tokens: readonly T[], symbol: string): T => {
  const token = tokens.find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} is not a supported token`);
  return token;
};

const zec = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.ZCASH_MAINNET), 'ZEC');
const usdcArb = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.ARBITRUM_MAINNET), 'USDC');
// #endregion find-tokens

console.log(swapTokens, mmTokens, zec, usdcArb);
