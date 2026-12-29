// #region tokens
import { ChainKeys, Sodax, type XToken } from '@sodax/sdk';

const sodax = new Sodax();

// find() returns XToken | undefined, so narrow before using the address
const bySymbol = (tokens: readonly XToken[], symbol: string) => {
  const token = tokens.find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} is not a supported swap token`);
  return token;
};

const mon = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.MONAD_MAINNET), 'MON');
const usdcBase = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BASE_MAINNET), 'USDC');
// #endregion tokens

console.log(mon.address, usdcBase.address);
