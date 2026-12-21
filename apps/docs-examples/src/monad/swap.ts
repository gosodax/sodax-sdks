import { ChainKeys, type Hex, type IEvmWalletProvider, type Sodax, type XToken } from '@sodax/sdk';

// #region quote-and-swap
import type { SolverIntentQuoteRequest } from '@sodax/sdk';

// #region quote
// 10 MON, built from the token's own decimals
const inputAmount = 10n * 10n ** BigInt(mon.decimals);

// Quote: 10 MON -> USDC on Base
const quoteResult = await sodax.swaps.getQuote({
  token_src: mon.address,
  token_dst: usdcBase.address,
  token_src_blockchain_id: ChainKeys.MONAD_MAINNET,
  token_dst_blockchain_id: ChainKeys.BASE_MAINNET,
  amount: inputAmount,
  quote_type: 'exact_input',
} satisfies SolverIntentQuoteRequest);

if (!quoteResult.ok) throw new Error('Quote failed');
const { quoted_amount } = quoteResult.value;
// #endregion quote

// An intent from Monad needs a deadline: it is the only way an unfilled intent is refunded
const deadlineResult = await sodax.swaps.getSwapDeadline(3600n); // one hour from now; must outlast relay settlement plus the fill
if (!deadlineResult.ok) throw new Error('Deadline lookup failed');

// Execute
const swapResult = await sodax.swaps.swap({
  params: {
    inputToken: mon.address,
    outputToken: usdcBase.address,
    inputAmount,
    minOutputAmount: (quoted_amount * 99n) / 100n, // your slippage policy
    deadline: deadlineResult.value,
    allowPartialFill: false, // must be false on a swap to or from Monad
    srcChainKey: ChainKeys.MONAD_MAINNET,
    dstChainKey: ChainKeys.BASE_MAINNET,
    srcAddress: await walletProvider.getWalletAddress(),
    dstAddress: recipientOnBase,
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
  },
  walletProvider,
});

if (swapResult.ok) {
  console.log('Submitted. Monad tx:', swapResult.value.intentDeliveryInfo.srcTxHash);
} else {
  console.error('Swap failed:', swapResult.error);
}
// #endregion quote-and-swap

// #region status
import { summarizeSwapStatus } from '@sodax/sdk';

// Poll by the Monad transaction hash (intentDeliveryInfo.srcTxHash) until the swap reaches a final status.
const status = await sodax.swaps.getDetailedStatus({
  srcChainKey: ChainKeys.MONAD_MAINNET,
  srcTxHash,
});
if (status.ok) console.log(summarizeSwapStatus(status.value).state); // 'pending', 'solved' or 'failed'
// #endregion status

// Built in the earlier steps or supplied by the reader; declared here so the shown regions compile.
declare const sodax: Sodax;
declare const walletProvider: IEvmWalletProvider;
declare const mon: XToken;
declare const usdcBase: XToken;
declare const recipientOnBase: Hex;
declare const srcTxHash: string;
