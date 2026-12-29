import {
  encodeAddress,
  isBitcoinMpcChainKey,
  readSignedBitcoinTx,
  type IBitcoinWalletProvider,
  type IWalletProvider,
  type RawTxReturnType,
  type SpokeChainKey,
} from '@sodax/dapp-kit';

/** False for an address MPC Bitcoin can only pay out to, such as `3…`. The SDK holds the rule: it throws for these. */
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

  const sent = await fetch(`${rpcUrl}/tx`, { method: 'POST', body: rawTx }).catch(() => undefined);
  if (sent?.ok) return txHash;

  // The node can hold the payment even when its answer is an error or never arrives.
  const seen = await fetch(`${rpcUrl}/tx/${txHash}`).catch(() => undefined);
  if (seen?.ok) return txHash;
  const reason = sent ? await sent.text() : 'no answer from the Bitcoin node';
  throw new Error(`Could not send ${txHash}: ${reason}. Look it up in a block explorer before you pay again.`);
}
