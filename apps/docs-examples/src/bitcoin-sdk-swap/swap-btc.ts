// #region swap
// #region quote
import {
  ChainKeys,
  DETAILED_STATUS_NOT_DELIVERED,
  type IBitcoinWalletProvider,
  type Sodax,
  type SolverIntentQuoteRequest,
  SolverIntentStatusCode,
  type SpokeChainKey,
  type SubmitTxInputV2,
  summarizeSwapStatus,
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

// #region create
export type SwapInput = {
  sodax: Sodax;
  walletProvider: IBitcoinWalletProvider;
  amount: bigint; // sats
  recipient: string; // the user's address on Base
  quotedUsdc: bigint; // the quote the user saw
};

/** Builds the payment for the user to sign, with what SODAX needs to finish the swap. Nothing is sent. */
export async function createBtcSwap({ sodax, walletProvider, amount, recipient, quotedUsdc }: SwapInput) {
  const route = btcQuoteRequest(sodax, amount);
  if (!route) throw new Error('BTC or USDC is not in the swap list');

  // The API answers this only with a valid key, so a missing one stops here, before anything is sent.
  const fromApi = await sodax.api.swaps.getDeadline({ offsetSeconds: 7_200 }); // 2 hours
  if (!fromApi.ok) throw fromApi.error;
  const deadline = BigInt(fromApi.value.deadline);

  const srcAddress = await walletProvider.getWalletAddress();
  const created = await sodax.swaps.createIntent<typeof BITCOIN, true>({
    params: {
      srcChainKey: BITCOIN,
      srcAddress,
      inputToken: route.token_src,
      inputAmount: amount,
      dstChainKey: BASE,
      dstAddress: recipient,
      outputToken: route.token_dst,
      minOutputAmount: (quotedUsdc * 98n) / 100n, // 2% slippage
      deadline,
      allowPartialFill: false, // required for Bitcoin
      data: '0x',
    },
    raw: true, // returns the payment instead of sending it
    extras: { srcPublicKey: await walletProvider.getPublicKey?.() }, // required for bc1p…
  });
  if (!created.ok) throw created.error;

  const { tx, intent, relayData } = created.value;
  const order = { srcChainKey: BITCOIN, walletAddress: srcAddress, intent, relayData: relayData.payload };
  return { psbt: tx.psbt, srcAddress, amount, walletProvider, deadline, order };
}

export type BtcSwapOrder = Awaited<ReturnType<typeof createBtcSwap>>['order'];
// #endregion create

// #region submit
/** Hands a sent swap to SODAX. Safe to repeat. */
export async function submitSwap(sodax: Sodax, swap: SubmitTxInputV2) {
  const submitted = await sodax.api.swaps.submitTx(swap);
  if (!submitted.ok) throw submitted.error;
  if (!submitted.value.success) throw new Error(submitted.value.data.message);
}
// #endregion submit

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
