// #region swap
// #region quote
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';
import type {
  CreateIntentParams,
  IBitcoinWalletProvider,
  Sodax,
  SolverIntentQuoteRequest,
  SpokeChainKey,
} from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

/** The quote to show before the swap. Undefined while BTC is not in the swap list. */
export function btcQuoteRequest(sodax: Sodax, amount: bigint) {
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  if (!btc || !usdc) return undefined;
  return {
    token_src: btc.address,
    token_dst: usdc.address,
    token_src_blockchain_id: BITCOIN,
    token_dst_blockchain_id: BASE,
    amount,
    quote_type: 'exact_input',
  } satisfies SolverIntentQuoteRequest;
}
// #endregion quote

// #region prepare
async function prepareSwap({ sodax, walletProvider, amount, recipient, quotedUsdc }: SwapInput) {
  const route = btcQuoteRequest(sodax, amount);
  if (!route) throw new Error('BTC or USDC is not in the swap list');

  const deadline = await sodax.swaps.getSwapDeadline(7_200n); // 2 hours
  if (!deadline.ok) throw deadline.error;

  return {
    srcChainKey: BITCOIN,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: route.token_src,
    inputAmount: amount,
    dstChainKey: BASE,
    dstAddress: recipient,
    outputToken: route.token_dst,
    minOutputAmount: (quotedUsdc * 98n) / 100n, // 2% slippage
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;
}
// #endregion prepare

// #region send
export type SavedSwap = { txHash?: string; submission?: string };
export type SwapStore = {
  load: () => SavedSwap | undefined;
  save: (swap: SavedSwap) => void;
  clear: () => void;
};
export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Asks the user to sign, sends the BTC, and saves what the server needs. */
export async function sendBtc(input: SwapInput, store: SwapStore) {
  if (store.load()) throw new Error('Finish the saved swap first');
  const params = await prepareSwap(input);

  store.save({}); // before the wallet opens
  const created = await input.sodax.swaps.createIntent<typeof BITCOIN, false>({
    params,
    walletProvider: input.walletProvider,
  });
  if (!created.ok) {
    // An error that carries a hash means the BTC may have been sent. Without one, nothing was sent.
    const txHash = created.error.context?.srcTxHash;
    if (txHash) store.save({ txHash });
    else store.clear();
    throw created.error;
  }

  store.save(toSavedSwap(params, created.value));
}

/** The hash, and what `submitTx` needs as JSON text. */
export function toSavedSwap(
  { srcChainKey, srcAddress }: CreateIntentParams,
  { tx, intent, relayData }: { tx: string; intent: object; relayData: { payload: string } },
): SavedSwap {
  const submission = { txHash: tx, srcChainKey, walletAddress: srcAddress, intent, relayData: relayData.payload };
  return {
    txHash: tx,
    submission: JSON.stringify(submission, (_, value) => (typeof value === 'bigint' ? value.toString() : value)),
  };
}
// #endregion send

// #region submit
/** Hands the saved swap to SODAX and returns its transaction hash. Safe to repeat. */
export async function submitSwap(sodax: Sodax, store: SwapStore) {
  const { txHash, submission } = store.load() ?? {};
  if (!txHash) throw new Error('Interrupted while signing. Check the wallet for a new transaction.');
  if (!submission) throw new Error('The payment may have been sent. Finish this swap with finishSwap.');

  const submitted = await sodax.api.swaps.submitTx(JSON.parse(submission));
  if (!submitted.ok) throw submitted.error;
  if (!submitted.value.success) throw new Error(submitted.value.data.message);
  return txHash;
}
// #endregion submit

// #region status
/** 'pending', 'solved' or 'failed'. */
export async function getSwapState(sodax: Sodax, srcTxHash: string, srcChainKey: SpokeChainKey = BITCOIN) {
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash });
  return status.ok ? summarizeSwapStatus(status.value).state : 'pending';
}
// #endregion status
// #endregion swap
