import type { GemWalletLike } from '@sodax/wallet-sdk-core';

// #region private-key
import { XrpWalletProvider } from '@sodax/wallet-sdk-core';

// The family seed of an ed25519 account (sEd…). Node.js only. Never ship a seed to a browser.
const walletProvider = new XrpWalletProvider({ privateKey: xrpSeed });

const srcAddress = await walletProvider.getWalletAddress(); // the r… address
// #endregion private-key

// #region browser
// `gemWallet` adapts GemWallet's API, or another wallet's, to the methods the provider calls.
const browserWalletProvider = new XrpWalletProvider({ gemWallet });
// #endregion browser

console.log(srcAddress, await browserWalletProvider.getWalletAddress());

// Supplied by the reader; declared here so the shown regions compile.
declare const xrpSeed: string;
declare const gemWallet: GemWalletLike;
