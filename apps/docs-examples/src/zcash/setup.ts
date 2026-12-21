// #region sdk-config
import { ChainKeys, Sodax } from '@sodax/sdk';

// Deposits and balance reads call a Zcash node with address indexing
// (getaddressutxos, getaddressbalance, getrawtransaction). The packaged default is empty.
const sodax = new Sodax({
  chains: {
    [ChainKeys.ZCASH_MAINNET]: { rpcUrl: zcashRpcUrl },
  },
});
// #endregion sdk-config

console.log(sodax.config.getSupportedSpokeChains().length);

// Supplied by the reader; declared here so the shown region compiles.
declare const zcashRpcUrl: string;
