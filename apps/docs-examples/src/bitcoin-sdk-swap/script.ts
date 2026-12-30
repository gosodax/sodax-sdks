// #region script
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { ChainKeys, type JsonSafe, type SavedBitcoinPayment, Sodax } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { finishSwap } from './finish-swap';
import { type BtcSwapOrder, btcQuoteRequest, createBtcSwap, getSwapState, submitSwap } from './swap-btc';

const { BTC_PRIVATE_KEY, RECIPIENT } = process.env;
if (!BTC_PRIVATE_KEY || !RECIPIENT) throw new Error('Set BTC_PRIVATE_KEY and RECIPIENT');

const walletProvider = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: `0x${BTC_PRIVATE_KEY.replace(/^0x/, '')}`, // hex
  network: 'MAINNET', // pays from the key's bc1q… address
});

const file = 'btc-swap.json';
type Payment = SavedBitcoinPayment<JsonSafe<BtcSwapOrder>>;
const store = {
  load: (): Payment | undefined => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined),
  save: (payment: Payment) => writeFileSync(file, JSON.stringify(payment)),
  clear: (txHash: string) => {
    if (store.load()?.txHash === txHash) rmSync(file);
  },
};

const sodax = new Sodax({ apiKey: process.env.SODAX_API_KEY });
const amount = 100_000n; // sats

async function getQuote() {
  const request = btcQuoteRequest(sodax, amount);
  if (!request) throw new Error('BTC or USDC is not in the swap list');
  const quote = await sodax.swaps.getQuote(request);
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);
  console.log(`About ${Number(quote.value.quoted_amount) / 1e6} USDC`);
  return quote.value.quoted_amount;
}

if (!store.load()) {
  const swap = await createBtcSwap({
    sodax,
    walletProvider,
    amount,
    recipient: RECIPIENT,
    quotedUsdc: await getQuote(),
  });
  const signed = await sodax.spoke.bitcoinMpc.signPayment({ ...swap, store });
  if (!signed.ok) throw signed.error;
}
const sent = await sodax.spoke.bitcoinMpc.resumePayment({
  store,
  submit: (order, txHash) => submitSwap(sodax, { ...order, txHash }),
});
const payment = store.load();
if (!payment?.sent) throw sent.ok ? new Error('The payment was cleared') : sent.error;
const { txHash } = payment;
console.log(`Sent ${txHash}. If this stops, run it again: it does not pay twice.`);

let state = await getSwapState(sodax, txHash);
if (!sent.ok && state !== 'stopped') throw sent.error; // a stopped swap is finished below
while (state === 'pending' || state === 'stopped') {
  if (state === 'stopped') await finishSwap(sodax, ChainKeys.BITCOIN_MPC_MAINNET, txHash);
  await new Promise(resolve => setTimeout(resolve, 30_000));
  state = await getSwapState(sodax, txHash);
}
console.log(state); // 'solved' or 'failed'
if (state === 'solved') store.clear(txHash);
else console.log(`The BTC comes back after the deadline. Delete ${file} once it has.`);
// #endregion script
