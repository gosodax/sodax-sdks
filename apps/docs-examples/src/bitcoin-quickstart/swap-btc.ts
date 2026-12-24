// #region swap
// #region prepare
import { ChainKeys, summarizeSwapStatus } from '@sodax/sdk';
import type { CreateIntentParams, IBitcoinWalletProvider, Sodax } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BASE = ChainKeys.BASE_MAINNET;

async function prepareSwap({ sodax, walletProvider, amount, recipient }: SwapInput) {
  const btc = sodax.swaps.getSupportedSwapTokensByChainId(BITCOIN).find(t => t.symbol === 'BTC');
  const usdc = sodax.swaps.getSupportedSwapTokensByChainId(BASE).find(t => t.symbol === 'USDC');
  if (!btc || !usdc) throw new Error('BTC to USDC swaps are not live yet');

  const quote = await sodax.swaps.getQuote({
    token_src: btc.address,
    token_dst: usdc.address,
    token_src_blockchain_id: BITCOIN,
    token_dst_blockchain_id: BASE,
    amount,
    quote_type: 'exact_input',
  });
  if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.message}`);

  const deadline = await sodax.swaps.getSwapDeadline(7_200n); // 2 hours
  if (!deadline.ok) throw deadline.error;

  return {
    srcChainKey: BITCOIN,
    srcAddress: await walletProvider.getWalletAddress(),
    inputToken: btc.address,
    inputAmount: amount,
    dstChainKey: BASE,
    dstAddress: recipient,
    outputToken: usdc.address,
    minOutputAmount: (quote.value.quoted_amount * 98n) / 100n, // 2% slippage
    deadline: deadline.value,
    allowPartialFill: false, // required for Bitcoin
    data: '0x',
  } satisfies CreateIntentParams;
}
// #endregion prepare

// #region send
export type SavedSwap = { deadline: string; txHash?: string };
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
};

async function sendBtc(input: SwapInput, store: SwapStore): Promise<SavedSwap> {
  const params = await prepareSwap(input);
  const deadline = params.deadline.toString();

  store.save({ deadline }); // before the wallet signs
  const created = await input.sodax.swaps.createIntent<typeof BITCOIN, false>({
    params,
    walletProvider: input.walletProvider,
  });

  // An error that carries a hash means the BTC may have been sent, so keep going with that hash.
  const txHash = created.ok ? created.value.tx : created.error.context?.srcTxHash;
  if (txHash) {
    store.save({ deadline, txHash });
    return { deadline, txHash };
  }
  store.clear(); // nothing was sent
  throw created.ok ? new Error('No transaction hash') : created.error;
}
// #endregion send

// #region finish
const isHex = (value: string): value is `0x${string}` => value.startsWith('0x');

async function readState(sodax: Sodax, srcTxHash: string) {
  const status = await sodax.swaps.getDetailedStatus({ srcChainKey: BITCOIN, srcTxHash });
  return status.ok ? summarizeSwapStatus(status.value).state : 'pending';
}

async function finishSwap(sodax: Sodax, txHash: string, deadline: bigint) {
  // Wait for the Bitcoin confirmation: about 10 minutes, sometimes an hour.
  const settled = await sodax.spoke.settle({
    chainKey: BITCOIN,
    tx: txHash,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused for Bitcoin
  });
  if (!settled.ok) throw settled.error.cause;
  const hubTxHash = settled.value.dstChainTxHash;
  if (!isHex(hubTxHash)) throw new Error('Invalid hub transaction hash');

  const state = await readState(sodax, txHash);
  if (state !== 'pending') return state;

  // Tell the solver to fill the swap. Past the deadline it is refunded instead.
  const { timestamp } = await sodax.hubProvider.publicClient.getBlock();
  if (timestamp < deadline) {
    const posted = await sodax.swaps.postExecution({ intent_tx_hash: hubTxHash });
    if (!posted.ok) throw posted.error;
  }

  for (let i = 0; i < 120; i++) {
    const state = await readState(sodax, txHash);
    if (state !== 'pending') return state;
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  return 'pending';
}
// #endregion finish

// #region run
/** Starts a swap, or resumes the saved one. After any error, call it again. */
export async function swapBtcToUsdc(input: SwapInput, store: SwapStore) {
  const { txHash, deadline } = store.load() ?? (await sendBtc(input, store));
  if (!txHash) throw new Error('Interrupted while signing. Check the wallet for a new BTC transaction.');

  const state = await finishSwap(input.sodax, txHash, BigInt(deadline));
  if (state === 'solved') store.clear();
  return state;
}
// #endregion run
// #endregion swap
