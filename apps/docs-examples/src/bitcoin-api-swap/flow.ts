import type { BitcoinPaymentStore, IBitcoinWalletProvider } from '@sodax/sdk';
import { createSwap, type SavedSwap, sendAndSubmit, toSavedSwap } from './swap-btc';

/** The page's steps in order. `store` is the reader's own storage. */
export async function swapBtc(
  walletProvider: IBitcoinWalletProvider,
  recipient: string,
  store: BitcoinPaymentStore<SavedSwap['order']>,
) {
  // #region flow
  // #region call-create
  const { psbt, quotedAmount, order } = await createSwap({
    from: await walletProvider.getWalletAddress(),
    publicKey: await walletProvider.getPublicKey?.(),
    recipient,
    sats: 100_000,
  });
  console.log(`About ${Number(quotedAmount) / 1e6} USDC`);
  // #endregion call-create

  // #region sign
  const signed = await walletProvider.signTransaction(psbt, true);
  // #endregion sign

  // #region call-send
  await store.save(toSavedSwap({ psbt, order }, signed));
  const { txHash } = await sendAndSubmit(store);
  // #endregion call-send
  // #endregion flow
  return txHash;
}
