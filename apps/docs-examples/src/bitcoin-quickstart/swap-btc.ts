// #region api
import { address, networks, payments, Psbt } from 'bitcoinjs-lib';

const SODAX_API = 'https://api.sodax.com/v1/swaps';
const BITCOIN_API = 'https://blockstream.info/api';
const BITCOIN = 'bitcoin-mpc';
const BASE = '0x2105.base';

async function sodax<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(`${SODAX_API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-api-key': process.env.SODAX_API_KEY ?? '', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${await res.text()}`);
  return res.json();
}
// #endregion api

// #region quote
type Token = { symbol: string; address: string };

async function findToken(chainKey: string, symbol: string) {
  const tokens = await sodax<Token[]>(`/tokens/${chainKey}`);
  const token = tokens.find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} on ${chainKey} is not live yet`);
  return token.address;
}

/** `amount` is in sats. */
export async function getQuote(amount: number) {
  const btc = await findToken(BITCOIN, 'BTC');
  const usdc = await findToken(BASE, 'USDC');
  const { quotedAmount } = await sodax<{ quotedAmount: string }>('/quote', {
    tokenSrc: btc,
    tokenSrcChainKey: BITCOIN,
    tokenDst: usdc,
    tokenDstChainKey: BASE,
    amount: String(amount),
    quoteType: 'exact_input',
  });
  return { btc, usdc, amount, quotedAmount };
}
// #endregion quote

// #region create
type Quote = Awaited<ReturnType<typeof getQuote>>;
type Payment = { to: string; value: string; data: string };
type Swap = {
  tx: Payment; // the BTC payment to make
  intent: { deadline: string };
  relayData: { payload: string };
};

/** `from` is the paying Bitcoin address. `recipient` is the user's address on Base. */
export async function createSwap(quote: Quote, from: string, recipient: string) {
  const { deadline } = await sodax<{ deadline: string }>('/deadline?offsetSeconds=7200'); // 2 hours
  const swap = await sodax<Swap>('/intents', {
    srcChainKey: BITCOIN,
    srcAddress: from,
    inputToken: quote.btc,
    inputAmount: String(quote.amount),
    dstChainKey: BASE,
    dstAddress: recipient,
    outputToken: quote.usdc,
    minOutputAmount: String((BigInt(quote.quotedAmount) * 98n) / 100n), // 2% slippage
    deadline,
    allowPartialFill: false, // required for Bitcoin
  });
  if (swap.tx.value !== String(quote.amount)) throw new Error('The payment is not the amount you quoted');
  return swap;
}
// #endregion create

// #region payment
type Utxo = { txid: string; vout: number; value: number; status: { confirmed: boolean } };

async function bitcoin<T>(path: string): Promise<T> {
  const res = await fetch(`${BITCOIN_API}${path}`);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json();
}

/** Builds the unsigned BTC payment. `from` must be a native SegWit address (bc1q…, 42 characters). */
export async function buildPayment(from: string, { to, value, data }: Payment) {
  const amount = Number(value);
  const script = payments.p2wpkh({ address: from, network: networks.bitcoin }).output;
  if (!script) throw new Error('Pay from a bc1q… address');
  if (!/^[0-9a-f]{64}$/.test(data)) throw new Error('Unexpected memo');

  const utxos = await bitcoin<Utxo[]>(`/address/${from}/utxo`);
  const feeRate = Math.ceil((await bitcoin<Record<string, number>>('/fee-estimates'))['3'] ?? 0); // sat per vbyte
  if (feeRate < 1 || feeRate > 500) throw new Error(`Unexpected fee rate: ${feeRate}`);

  const psbt = new Psbt({ network: networks.bitcoin });
  let total = 0;
  let fee = 116 * feeRate; // everything except the inputs
  // Skip unconfirmed coins, and tiny ones: they can hold an inscription.
  const coins = utxos.filter(u => u.status.confirmed && u.value > 1_000).sort((a, b) => b.value - a.value);
  for (const coin of coins) {
    if (total >= amount + fee) break;
    psbt.addInput({ hash: coin.txid, index: coin.vout, witnessUtxo: { script, value: coin.value } });
    total += coin.value;
    fee += 68 * feeRate;
  }
  const change = total - amount - fee;
  if (change < 0) throw new Error(`Not enough BTC: have ${total} sats, need ${amount + fee}`);

  // Keep this order: SODAX looks for the payment in the first output.
  psbt.addOutput({ script: address.toOutputScript(to, networks.bitcoin), value: amount });
  psbt.addOutput({ script: Buffer.from(`6a20${data}`, 'hex'), value: 0 }); // OP_RETURN with the swap's memo
  if (change >= 546) psbt.addOutput({ script, value: change }); // less than this goes to the miner
  return psbt;
}
// #endregion payment

// #region send
export type SignedSwap = Swap & { from: string; txHash: string; rawTx: string };

/** Sends the BTC. Safe to repeat: it is always the same transaction. */
export async function sendBtc({ txHash, rawTx, intent }: SignedSwap) {
  const seen = await fetch(`${BITCOIN_API}/tx/${txHash}`);
  if (seen.ok) return; // already sent
  if (seen.status !== 404) throw new Error('Cannot read the Bitcoin network. Try again.');
  if (Number(intent.deadline) < Date.now() / 1000 + 3_600) throw new Error('Too late to send. Start a new swap.');

  const sent = await fetch(`${BITCOIN_API}/tx`, { method: 'POST', body: rawTx });
  if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
}
// #endregion send

// #region submit
/** Hands the swap to SODAX. Safe to repeat. */
export async function submitSwap({ txHash, from, intent, relayData }: SignedSwap) {
  await sodax('/submit-tx', {
    txHash,
    srcChainKey: BITCOIN,
    walletAddress: from,
    intent, // exactly as /intents returned it
    relayData: relayData.payload,
  });
}
// #endregion submit

// #region status
/** 'solved' and 'failed' are final. Anything else is still in progress. */
export async function getStatus(txHash: string) {
  const query = new URLSearchParams({ txHash, srcChainKey: BITCOIN });
  const { data } = await sodax<{ data: { status: string; userMessage?: string } }>(`/submit-tx/status?${query}`);
  return data;
}
// #endregion status
