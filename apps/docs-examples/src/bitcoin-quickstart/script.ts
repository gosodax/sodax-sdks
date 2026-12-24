// #region script
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { btcQuoteRequest, swapBtcToUsdc } from './swap-btc.js';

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

const sodax = new Sodax();
const amount = 100_000n; // sats

async function getQuote() {
  const request = btcQuoteRequest(sodax, amount);
  if (!request) throw new Error('BTC to USDC swaps are not live yet');
  const quote = await sodax.swaps.getQuote(request);
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);
  console.log(`About ${Number(quote.value.quoted_amount) / 1e6} USDC`);
  return quote.value.quoted_amount;
}

const quotedUsdc = store.load() ? undefined : await getQuote(); // a saved swap needs no quote
const state = await swapBtcToUsdc({ sodax, walletProvider, amount, recipient: RECIPIENT, quotedUsdc }, store);
console.log(state); // 'solved', 'failed' or 'pending'
// #endregion script
