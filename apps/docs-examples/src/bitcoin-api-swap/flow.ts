import type { IBitcoinWalletProvider } from '@sodax/sdk';
import { createSwap, type SavedSwap, sendAndSubmit, toSavedSwap } from './swap-btc.js';

/** The page's steps in order. `saveSwap` is the reader's own storage. */
export async function swapBtc(
  walletProvider: IBitcoinWalletProvider,
  recipient: string,
  saveSwap: (swap: SavedSwap) => Promise<void>,
) {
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
  const swap = toSavedSwap({ psbt, order }, signed);
  await saveSwap(swap); // your own function: store it in your database
  await sendAndSubmit(swap);
  // #endregion call-send
  return swap;
}
