import {
  isBitcoinMpcChainKey,
  type IBitcoinWalletProvider,
  type IWalletProvider,
  type RawTxReturnType,
  type SpokeChainKey,
} from '@sodax/dapp-kit';

/** Adds the wallet's public key, which the API needs to build a payment from a Taproot (`bc1p…`) address. */
export async function withBitcoinPublicKey<T extends { srcChainKey: string; srcPublicKey?: string }>(
  body: T,
  walletProvider: IWalletProvider,
): Promise<T> {
  if (!isBitcoinMpcChainKey(body.srcChainKey as SpokeChainKey)) return body;
  return { ...body, srcPublicKey: await (walletProvider as IBitcoinWalletProvider).getPublicKey?.() };
}

/** The unsigned Bitcoin payment in an API answer. */
export function readPsbt(tx: RawTxReturnType): string {
  if (!('psbt' in tx) || typeof tx.psbt !== 'string') throw new Error('The API returned no Bitcoin payment');
  return tx.psbt;
}
