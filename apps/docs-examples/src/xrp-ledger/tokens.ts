// #region discover
import { ChainKeys, Sodax } from '@sodax/sdk';

const sodax = new Sodax();

// Swappable assets on XRP Ledger
const swapTokens = sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.XRP_MAINNET);

// Money market assets on XRP Ledger
const mmTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.XRP_MAINNET);
// #endregion discover

// #region find-tokens
// find() returns XToken | undefined, so narrow before using the address
const bySymbol = <T extends { symbol: string }>(tokens: readonly T[], symbol: string): T => {
  const token = tokens.find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} is not a supported token`);
  return token;
};

const xrp = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.XRP_MAINNET), 'XRP');
const usdcArb = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.ARBITRUM_MAINNET), 'USDC');
// #endregion find-tokens

console.log(swapTokens, mmTokens, xrp, usdcArb);
