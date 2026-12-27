// #region create
import { ChainKeys, type Result, Sodax } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;
const swaps = new Sodax({ apiKey: process.env.SODAX_API_KEY }).api.swaps;

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

async function findToken(chainKey: string, symbol: string) {
  const token = unwrap(await swaps.getTokensByChain(chainKey)).find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} on ${chainKey} is not in the swap list`);
  return token.address;
}

type SwapInput = {
  from: string; // the Bitcoin address that pays
  publicKey?: string; // its public key, required for bc1p…
  recipient: string; // the address on Base that receives the USDC
  sats: number;
};

export async function createSwap({ from, publicKey, recipient, sats }: SwapInput) {
  const btc = await findToken(BITCOIN, 'BTC');
  const usdc = await findToken(BASE, 'USDC');

  const { quotedAmount } = unwrap(
    await swaps.getQuote({
      tokenSrc: btc,
      tokenSrcChainKey: BITCOIN,
      tokenDst: usdc,
      tokenDstChainKey: BASE,
      amount: String(sats),
      quoteType: 'exact_input',
    }),
  );
  const { deadline } = unwrap(await swaps.getDeadline({ offsetSeconds: 7_200 })); // 2 hours

  const { tx, intent, relayData } = unwrap(
    await swaps.createIntent({
      srcChainKey: BITCOIN,
      srcAddress: from,
      srcPublicKey: publicKey,
      inputToken: btc,
      inputAmount: String(sats),
      dstChainKey: BASE,
      dstAddress: recipient,
      outputToken: usdc,
      minOutputAmount: String((BigInt(quotedAmount) * 98n) / 100n), // 2% slippage
      deadline,
      allowPartialFill: false, // required for Bitcoin
    }),
  );
  if (!('psbt' in tx) || typeof tx.psbt !== 'string') throw new Error('The API returned no Bitcoin payment');

  const order = { srcChainKey: BITCOIN, walletAddress: from, intent, relayData: relayData.payload };
  return { psbt: tx.psbt, quotedAmount, order };
}
// #endregion create

// #region send
import { readSignedBitcoinTx } from '@sodax/sdk';

const BITCOIN_API = 'https://blockstream.info/api';

type CreatedSwap = Pick<Awaited<ReturnType<typeof createSwap>>, 'psbt' | 'order'>;
export type SavedSwap = ReturnType<typeof toSavedSwap>;

/** What to save: the signed payment, and what SODAX needs to finish the swap. Safe for JSON. */
export function toSavedSwap({ psbt, order }: CreatedSwap, signed: string) {
  const { txHash, rawTx } = readSignedBitcoinTx(signed, psbt); // throws if the wallet changed the payment
  return { rawTx, submission: { ...order, txHash } };
}

/** Sends the BTC unless it was sent before, then hands the swap to SODAX. Safe to repeat. */
export async function sendAndSubmit({ rawTx, submission }: SavedSwap) {
  const { txHash, intent } = submission;

  const seen = await fetch(`${BITCOIN_API}/tx/${txHash}`);
  if (seen.status === 404) {
    if (Number(intent.deadline) < Date.now() / 1000 + 3_600) throw new Error(`Too late to send ${txHash}`);
    const sent = await fetch(`${BITCOIN_API}/tx`, { method: 'POST', body: rawTx });
    if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
  } else if (!seen.ok) {
    throw new Error('Cannot read the Bitcoin network');
  }

  const { success, data } = unwrap(await swaps.submitTx(submission));
  if (!success) throw new Error(data.message);
}
// #endregion send

// #region status
export async function getSwapState(txHash: string) {
  const { success, data } = unwrap(await swaps.getSubmitTxStatus({ txHash, srcChainKey: BITCOIN }));
  if (!success) return 'pending';
  if (data.status === 'solved' || data.status === 'failed') return data.status;
  return data.abandonedAt ? 'stopped' : 'pending';
}
// #endregion status
