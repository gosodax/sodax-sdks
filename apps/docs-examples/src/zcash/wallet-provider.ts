import type { ZcashWalletLike } from '@sodax/wallet-sdk-core';

// #region private-key
import { ZcashWalletProvider } from '@sodax/wallet-sdk-core';

// A 32-byte secp256k1 key as hex. Node.js only; never ship a private key to a browser.
const walletProvider = new ZcashWalletProvider({ privateKey: zcashPrivateKey });

const srcAddress = await walletProvider.getWalletAddress(); // the mainnet t1… address
// #endregion private-key

// #region browser
// `wallet` adapts your wallet's API to getAddress, sendTransfer and signMessage.
const browserWalletProvider = new ZcashWalletProvider({ wallet: zcashWallet });
// #endregion browser

console.log(srcAddress, await browserWalletProvider.getWalletAddress());

// Supplied by the reader; declared here so the shown regions compile.
declare const zcashPrivateKey: string;
declare const zcashWallet: ZcashWalletLike;
