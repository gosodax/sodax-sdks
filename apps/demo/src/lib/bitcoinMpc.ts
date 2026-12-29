import {
  encodeAddress,
  isBitcoinMpcChainKey,
  readSignedBitcoinTx,
  type IBitcoinWalletProvider,
  type IWalletProvider,
  type RawTxReturnType,
  type SpokeChainKey,
} from '@sodax/dapp-kit';

/**
 * False for an address MPC Bitcoin can only pay out to, such as `3…`. The SDK holds the rule: it throws for these.
 * Its balance reads 0 there even when it holds BTC, so show no balance.
 */
export function canPayFrom(chainKey: string, address: string | undefined): boolean {
  if (!address || !isBitcoinMpcChainKey(chainKey as SpokeChainKey)) return true;
  try {
    encodeAddress(chainKey as SpokeChainKey, address);
    return true;
  } catch {
    return false;
  }
}

/** Adds the wallet's public key, which the API needs to build a payment from a Taproot (`bc1p…`) address. */
export async function withBitcoinPublicKey<T extends { srcChainKey: string; srcPublicKey?: string }>(
  body: T,
  walletProvider: IWalletProvider,
): Promise<T> {
  if (!isBitcoinMpcChainKey(body.srcChainKey as SpokeChainKey)) return body;
  return { ...body, srcPublicKey: await (walletProvider as IBitcoinWalletProvider).getPublicKey?.() };
}

const SEND_ATTEMPTS = 4;
const RETRY_DELAY_MS = 2_000;
const REQUEST_TIMEOUT_MS = 10_000;

/** Signs the Bitcoin payment the API built and sends it through the Esplora API at `rpcUrl`. Resolves to the txid. */
export async function signAndSendBitcoin(args: {
  tx: RawTxReturnType;
  walletProvider: IWalletProvider;
  rpcUrl: string;
}): Promise<string> {
  const { tx, rpcUrl } = args;
  if (!('psbt' in tx) || typeof tx.psbt !== 'string') throw new Error('The API returned no Bitcoin payment');

  const signed = await (args.walletProvider as IBitcoinWalletProvider).signTransaction(tx.psbt, true);
  const { txHash, rawTx } = readSignedBitcoinTx(signed, tx.psbt);

  const request = (path: string, init?: RequestInit) =>
    fetch(`${rpcUrl}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(() => undefined);

  // The node can hold the payment even when its answer is an error or never arrives. Sending the same signed payment
  // again cannot pay twice.
  let reason = 'no answer from the Bitcoin node';
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
    const sent = await request('/tx', { method: 'POST', body: rawTx });
    if (sent?.ok) return txHash;
    const seen = await request(`/tx/${txHash}`);
    if (seen?.ok) return txHash;
    if (sent) reason = await sent.text().catch(() => `HTTP ${sent.status}`);
    if (attempt < SEND_ATTEMPTS) await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
  }
  throw new Error(`Could not send ${txHash}: ${reason}. Look it up in a block explorer before you pay again.`);
}
