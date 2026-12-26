// #region swap
// #region quote
import { ChainKeys, DETAILED_STATUS_NOT_DELIVERED, SolverIntentStatusCode } from '@sodax/sdk';
import { readSignedBitcoinTx } from '@sodax/sdk/chains/bitcoin';
import { summarizeSwapStatus } from '@sodax/sdk/features/swaps';
import type {
  CreateIntentParams,
  IBitcoinWalletProvider,
  Sodax,
  SolverIntentQuoteRequest,
  SpokeChainKey,
  SubmitTxRequestV2,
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

// #region sign
/** The signed payment, and what SODAX needs to finish the swap. Safe for JSON. */
export type SavedSwap = { rawTx: string; submission: SubmitTxRequestV2; tried?: boolean; sent?: boolean };
export type SwapStore = {
  load: () => SavedSwap | undefined;
  save: (swap: SavedSwap) => void;
  clear: (txHash: string) => void; // only if this is still the saved swap
};
export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Asks the user to sign, and saves the signed payment. Nothing is sent yet. */
export async function signBtc(input: SwapInput, store: SwapStore) {
  const { sodax, walletProvider } = input;
  const params = await prepareSwap(input);
  const created = await sodax.swaps.createIntent<typeof BITCOIN, true>({
    params,
    raw: true, // returns the payment instead of sending it
    extras: { srcPublicKey: await walletProvider.getPublicKey?.() }, // required for bc1p…
  });
  if (!created.ok) throw created.error;

  const signed = await walletProvider.signTransaction(created.value.tx.psbt, true);
  const { txHash, rawTx } = await readSignedBitcoinTx(signed);
  if (store.load()) throw new Error('Finish the saved swap first'); // another tab saved one meanwhile
  store.save({ rawTx, submission: toSubmission(params, txHash, created.value) });
}

/** What `submitTx` needs, with bigints as text. */
export function toSubmission(
  { srcChainKey, srcAddress }: CreateIntentParams,
  txHash: string,
  { intent, relayData }: { intent: object; relayData: { payload: string } },
): SubmitTxRequestV2 {
  const submission = { txHash, srcChainKey, walletAddress: srcAddress, intent, relayData: relayData.payload };
  return JSON.parse(JSON.stringify(submission, (_, value) => (typeof value === 'bigint' ? value.toString() : value)));
}
// #endregion sign

// #region send
/** Sends the saved payment, unless it was sent before. Safe to repeat: it is always the same payment. */
export async function sendBtc(sodax: Sodax, store: SwapStore) {
  const saved = store.load();
  if (!saved) throw new Error('No saved swap');
  const { txHash, intent } = saved.submission;
  // Another tab may have changed this swap, or saved a newer one.
  const latest = () => {
    const swap = store.load();
    return swap?.submission.txHash === txHash ? swap : undefined;
  };
  const remember = (progress: Pick<SavedSwap, 'tried' | 'sent'>) => {
    const current = latest();
    if (current) store.save({ ...current, ...progress });
  };
  // Bitcoin took it before. A day after the deadline, check again, in case Bitcoin dropped it.
  if (saved.sent && Date.now() / 1000 < Number(intent.deadline) + 86_400) return saved.submission;

  const { rpcUrl } = sodax.config.getChainConfig(BITCOIN); // an Esplora API
  const seen = await fetch(`${rpcUrl}/tx/${txHash}`);
  if (seen.status === 404) {
    if (Number(intent.deadline) < Date.now() / 1000 + 3_600) {
      if (latest()?.tried) throw new Error(`${txHash} may still arrive. Do not pay again yet.`);
      store.clear(txHash);
      throw new Error(`Too late to send ${txHash}. Nothing was paid. Start again.`);
    }
    remember({ tried: true });
    const sent = await fetch(`${rpcUrl}/tx`, { method: 'POST', body: saved.rawTx });
    if (!sent.ok) throw new Error(`Bitcoin did not accept ${txHash}: ${await sent.text()}`);
  } else if (!seen.ok) {
    throw new Error('Cannot read the Bitcoin network');
  }
  remember({ tried: true, sent: true });
  await sodax.spoke.submitMpcDeposit({ chainKey: BITCOIN, txHash }); // so that SODAX expects it
  return saved.submission;
}

/** Hands a sent swap to SODAX. Safe to repeat. */
export async function submitSwap(sodax: Sodax, submission: SubmitTxRequestV2) {
  const submitted = await sodax.api.swaps.submitTx(submission);
  if (!submitted.ok) throw submitted.error;
  if (!submitted.value.success) throw new Error(submitted.value.data.message);
}
// #endregion send

// #region status
/** 'pending', 'solved', 'failed', or 'stopped' when nobody is working on the swap. */
export function toSwapState(status: Awaited<ReturnType<Sodax['swaps']['getDetailedStatus']>>) {
  if (!status.ok) return status.error.context?.reason === DETAILED_STATUS_NOT_DELIVERED ? 'stopped' : 'pending';
  const { source, data } = status.value;
  if (source === 'solver' && data.status === SolverIntentStatusCode.NOT_FOUND) return 'stopped';
  return summarizeSwapStatus(status.value).state;
}

export async function getSwapState(sodax: Sodax, srcTxHash: string, srcChainKey: SpokeChainKey = BITCOIN) {
  return toSwapState(await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash }));
}
// #endregion status
// #endregion swap
