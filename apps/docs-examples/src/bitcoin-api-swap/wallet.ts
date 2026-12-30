// #region wallet
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: '0x…', // 64 hex characters, not WIF
  network: 'MAINNET',
  addressType: 'P2WPKH', // pays from bc1q…; use 'P2TR' for bc1p…
});
// #endregion wallet

export { walletProvider };
