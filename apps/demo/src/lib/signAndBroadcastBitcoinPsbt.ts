import type { IBitcoinWalletProvider } from '@sodax/dapp-kit';
import { readSignedBitcoinTx } from '@sodax/sdk/chains/bitcoin';
import { BITCOIN_RPC_URL } from '@/constants';

/**
 * Signs a Bitcoin payment that a SODAX API built, sends it, and returns its transaction id. Throws only when the node
 * refused the payment: after an unclear answer it may still arrive, so the caller must submit it and not pay again.
 */
export async function signAndBroadcastBitcoinPsbt(
  psbt: string,
  walletProvider: IBitcoinWalletProvider,
): Promise<string> {
  const { txHash, rawTx } = await readSignedBitcoinTx(await walletProvider.signTransaction(psbt, true));
  const response = await fetch(`${BITCOIN_RPC_URL}/tx`, { method: 'POST', body: rawTx }).catch(() => undefined);
  if (response && response.status >= 400 && response.status < 500)
    throw new Error(`Bitcoin did not accept ${txHash}: ${await response.text()}`);
  return txHash;
}
