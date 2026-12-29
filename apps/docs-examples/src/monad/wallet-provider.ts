import type { Hex } from '@sodax/sdk';

// #region private-key
import { ChainKeys, spokeChainConfig } from '@sodax/sdk';
import { EvmWalletProvider } from '@sodax/wallet-sdk-core';

const walletProvider = new EvmWalletProvider({
  privateKey, // Node.js only; never ship a private key to a browser
  chainId: ChainKeys.MONAD_MAINNET,
  rpcUrl: spokeChainConfig[ChainKeys.MONAD_MAINNET].rpcUrl, // the SDK default; use your own node in production
});
// #endregion private-key

console.log(await walletProvider.getWalletAddress());

// Supplied by the reader; declared here so the shown region compiles.
declare const privateKey: Hex;
