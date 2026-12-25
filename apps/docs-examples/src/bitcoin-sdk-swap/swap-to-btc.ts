// #region to-btc
import {
  ChainKeys,
  type CreateIntentParams,
  type IEvmWalletProvider,
  type Sodax,
  type SubmitTxRequestV2,
} from '@sodax/sdk';
import { toSubmission } from './swap-btc';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

export type SwapToBtcInput = {
  sodax: Sodax;
  walletProvider: IEvmWalletProvider;
  amount: bigint; // USDC, 6 decimals
  recipient: string; // the user's Bitcoin address, any standard type
  quotedSats: bigint; // the quote the user saw
};

/** `{}` while the wallet is open. A wallet here signs and sends in one step, so an error may leave only the hash. */
export type SavedUsdcSwap = { txHash?: string; submission?: SubmitTxRequestV2 };
export type UsdcSwapStore = {
  load: () => SavedUsdcSwap | undefined;
  save: (swap: SavedUsdcSwap) => void;
  clear: () => void;
};

/** Sends USDC from Base, and saves what SODAX needs. */
export async function sendUsdcForBtc(input: SwapToBtcInput, store: UsdcSwapStore) {
  const { sodax, walletProvider, amount, recipient, quotedSats } = input;
  if (store.load()) throw new Error('Finish the saved swap first');

  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  if (!usdc || !btc) throw new Error('USDC or BTC is not in the swap list');

  const deadline = await sodax.swaps.getSwapDeadline(1_800n); // 30 minutes, leaves time to approve
  if (!deadline.ok) throw deadline.error;

  const params = {
    srcChainKey: BASE,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: usdc.address,
    inputAmount: amount,
    dstChainKey: BITCOIN,
    dstAddress: recipient,
    outputToken: btc.address,
    minOutputAmount: (quotedSats * 98n) / 100n, // 2% slippage; the quote already has the payout fee taken off
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;

  const allowed = await sodax.swaps.isAllowanceValid({ params, walletProvider });
  if (!allowed.ok) throw allowed.error;
  if (!allowed.value) {
    const approval = await sodax.swaps.approve<typeof BASE, false>({ params, walletProvider });
    if (!approval.ok) throw approval.error;
    const receipt = await walletProvider.waitForTransactionReceipt(approval.value);
    if (receipt.status !== 'success') throw new Error('The approval failed');
  }

  // Check again right before saving, with no `await` in between, so that two tabs cannot both pay.
  if (store.load()) throw new Error('Finish the saved swap first');
  store.save({}); // before the wallet opens
  const created = await sodax.swaps.createIntent<typeof BASE, false>({ params, walletProvider });
  if (!created.ok) {
    // With this code the USDC may have been sent. Any other error comes before that.
    const { code, context } = created.error;
    if (code === 'INTENT_CREATION_FAILED') store.save({ txHash: context?.srcTxHash });
    else store.clear();
    throw created.error;
  }
  const { tx: txHash } = created.value;
  store.save({ txHash, submission: toSubmission(params, txHash, created.value) });
}
// #endregion to-btc
