// #region script
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { swapBtcToUsdc } from './swap-btc.js';

const { BTC_PRIVATE_KEY, RECIPIENT } = process.env;
if (!BTC_PRIVATE_KEY || !RECIPIENT) throw new Error('Set BTC_PRIVATE_KEY and RECIPIENT');

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: `0x${BTC_PRIVATE_KEY.replace(/^0x/, '')}`, // hex
  network: 'MAINNET', // pays from the key's bc1q… address
});

const file = 'btc-swap.json';
const store = {
  load: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined),
  save: (swap: object) => writeFileSync(file, JSON.stringify(swap)),
  clear: () => rmSync(file, { force: true }),
};

const state = await swapBtcToUsdc(
  { sodax: new Sodax(), walletProvider, amount: 100_000n, recipient: RECIPIENT },
  store,
);
console.log(state); // 'solved', 'failed' or 'pending'
// #endregion script
