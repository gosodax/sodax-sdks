// #region script
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as ecc from '@bitcoinerlab/secp256k1';
import { networks, payments } from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { buildPayment, createSwap, getQuote, getStatus, sendBtc, type SignedSwap, submitSwap } from './swap-btc.js';

const { BTC_WIF, RECIPIENT } = process.env;
if (!BTC_WIF || !RECIPIENT) throw new Error('Set BTC_WIF and RECIPIENT');

const key = ECPairFactory(ecc).fromWIF(BTC_WIF, networks.bitcoin);
const from = payments.p2wpkh({ pubkey: key.publicKey, network: networks.bitcoin }).address;
if (!from) throw new Error('Invalid BTC_WIF');
console.log(`Paying from ${from}`);

const file = 'btc-swap.json';
if (!existsSync(file)) {
  const quote = await getQuote(100_000); // sats
  console.log(`About ${Number(quote.quotedAmount) / 1e6} USDC`);

  const swap = await createSwap(quote, from, RECIPIENT);
  const payment = await buildPayment(from, swap.tx);
  const signed = payment.signAllInputs(key).finalizeAllInputs().extractTransaction();

  // Save before sending. If anything stops after this, run the script again.
  writeFileSync(file, JSON.stringify({ ...swap, from, txHash: signed.getId(), rawTx: signed.toHex() }));
}

const swap: SignedSwap = JSON.parse(readFileSync(file, 'utf8'));
await sendBtc(swap);
await submitSwap(swap);
console.log(`Submitted ${swap.txHash}. You can stop here, and run this again to check.`);

let result = await getStatus(swap.txHash);
while (result.status !== 'solved' && result.status !== 'failed') {
  await new Promise(resolve => setTimeout(resolve, 30_000));
  result = await getStatus(swap.txHash);
}
console.log(result.status, result.userMessage ?? '');
if (result.status === 'solved') rmSync(file);
// #endregion script
