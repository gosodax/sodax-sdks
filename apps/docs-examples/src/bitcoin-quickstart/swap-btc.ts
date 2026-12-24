// #region script
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { ChainKeys, readSignedBitcoinTx, type Result, Sodax, type SubmitTxRequestV2 } from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';

const { SODAX_API_KEY, BTC_PRIVATE_KEY, RECIPIENT } = process.env;
if (!SODAX_API_KEY || !BTC_PRIVATE_KEY || !RECIPIENT) throw new Error('Set the three environment variables');

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;
const BITCOIN_API = 'https://blockstream.info/api';
const AMOUNT = 100_000; // sats
const FILE = 'btc-swap.json';

const swaps = new Sodax({ apiKey: SODAX_API_KEY }).api.swaps;
const wallet = new BitcoinWalletProvider({
  type: 'PRIVATE_KEY',
  privateKey: `0x${BTC_PRIVATE_KEY.replace(/^0x/, '')}`,
  network: 'MAINNET',
  addressType: 'P2WPKH', // pays from a bc1q… address; use 'P2TR' for bc1p…
});
const from = await wallet.getWalletAddress();
console.log(`Paying from ${from}`);

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function findToken(chainKey: string, symbol: string) {
  const token = unwrap(await swaps.getTokensByChain(chainKey)).find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} on ${chainKey} is not in the swap list`);
  return token.address;
}

if (!existsSync(FILE)) {
  // 1. Get a price.
  const btc = await findToken(BITCOIN, 'BTC');
  const usdc = await findToken(BASE, 'USDC');
  const { quotedAmount } = unwrap(
    await swaps.getQuote({
      tokenSrc: btc,
      tokenSrcChainKey: BITCOIN,
      tokenDst: usdc,
      tokenDstChainKey: BASE,
      amount: String(AMOUNT),
      quoteType: 'exact_input',
    }),
  );
  console.log(`About ${Number(quotedAmount) / 1e6} USDC`);

  // 2. Create the swap.
  const { deadline } = unwrap(await swaps.getDeadline({ offsetSeconds: 7_200 })); // 2 hours
  const { tx, intent, relayData } = unwrap(
    await swaps.createIntent({
      srcChainKey: BITCOIN,
      srcAddress: from,
      srcPublicKey: await wallet.getPublicKey(),
      inputToken: btc,
      inputAmount: String(AMOUNT),
      dstChainKey: BASE,
      dstAddress: RECIPIENT,
      outputToken: usdc,
      minOutputAmount: String((BigInt(quotedAmount) * 98n) / 100n), // 2% slippage
      deadline,
      allowPartialFill: false, // required for Bitcoin
    }),
  );
  if (!('psbt' in tx) || typeof tx.psbt !== 'string') throw new Error('The API returned no Bitcoin payment');

  // 3. Sign the payment, and save it before sending.
  const { txHash, rawTx } = readSignedBitcoinTx(await wallet.signTransaction(tx.psbt, true));
  const submission = { txHash, srcChainKey: BITCOIN, walletAddress: from, intent, relayData: relayData.payload };
  writeFileSync(FILE, JSON.stringify({ rawTx, submission }), { flag: 'wx' }); // never replaces a saved swap
}

const { rawTx, submission }: { rawTx: string; submission: SubmitTxRequestV2 } = JSON.parse(readFileSync(FILE, 'utf8'));
const { txHash, intent } = submission;

// 4. Send the BTC, unless it was sent before.
const seen = await fetch(`${BITCOIN_API}/tx/${txHash}`);
if (seen.status === 404) {
  if (Number(intent.deadline) < Date.now() / 1000 + 3_600) throw new Error(`Too late to send ${txHash}`);
  const sent = await fetch(`${BITCOIN_API}/tx`, { method: 'POST', body: rawTx });
  if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
} else if (!seen.ok) {
  throw new Error('Cannot read the Bitcoin network');
}

// 5. Submit it. From here SODAX does the rest.
const submitted = unwrap(await swaps.submitTx(submission));
if (!submitted.success) throw new Error(submitted.data.message);
console.log(`Submitted ${txHash}. You can stop here, and run this again to check.`);

// 6. Check until it ends.
while (true) {
  const answer = await swaps.getSubmitTxStatus({ txHash, srcChainKey: BITCOIN });
  if (answer.ok && answer.value.success) {
    const { status, abandonedAt, userMessage = '' } = answer.value.data;
    const end = status === 'solved' || status === 'failed' ? status : abandonedAt && 'stopped';
    if (end) {
      console.log(end, userMessage);
      if (end === 'solved') rmSync(FILE);
      break;
    }
  }
  await new Promise(resolve => setTimeout(resolve, 30_000));
}
// #endregion script
