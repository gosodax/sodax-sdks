import { ChainKeys, type IXrpWalletProvider, type Sodax, type XToken } from '@sodax/sdk';
import { resumeXrpSwap } from './recover.js';

// #region quote
import type { SolverIntentQuoteRequest } from '@sodax/sdk';

// Quote: 20 XRP on XRP Ledger -> USDC on Arbitrum. Amounts are in the token's smallest unit.
const amount = 20n * 10n ** BigInt(xrp.decimals);

const quoteResult = await sodax.swaps.getQuote({
  token_src: xrp.address,
  token_dst: usdcArb.address,
  token_src_blockchain_id: ChainKeys.XRP_MAINNET,
  token_dst_blockchain_id: ChainKeys.ARBITRUM_MAINNET,
  amount,
  quote_type: 'exact_input',
} satisfies SolverIntentQuoteRequest);

if (!quoteResult.ok) throw new Error('No quote', { cause: quoteResult.error });
const minOutputAmount = (quoteResult.value.quoted_amount * 99n) / 100n; // your slippage policy
// #endregion quote

// #region swap
import type { CreateIntentParams } from '@sodax/sdk';

// A swap from XRP Ledger cannot be cancelled, only expire, so it always needs a deadline.
const deadlineResult = await sodax.swaps.getSwapDeadline(3600n); // one hour from now
if (!deadlineResult.ok) throw new Error('Deadline lookup failed', { cause: deadlineResult.error });

const params: CreateIntentParams<typeof ChainKeys.XRP_MAINNET> = {
  inputToken: xrp.address,
  outputToken: usdcArb.address,
  inputAmount: amount,
  minOutputAmount,
  deadline: deadlineResult.value,
  allowPartialFill: false, // refused to or from XRP Ledger
  srcChainKey: ChainKeys.XRP_MAINNET,
  dstChainKey: ChainKeys.ARBITRUM_MAINNET,
  srcAddress: await walletProvider.getWalletAddress(), // the r… address that pays
  dstAddress: recipient, // recipient on the destination network
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
};

const swapResult = await sodax.swaps.swap({ params, walletProvider });

if (!swapResult.ok) {
  const srcTxHash = swapResult.error.context?.srcTxHash;
  // The payment was already sent: resume that deposit, never swap again.
  if (srcTxHash) await resumeXrpSwap(sodax, srcTxHash);
  else throw new Error(`Swap failed: ${swapResult.error.code}`, { cause: swapResult.error });
}
// #endregion swap

// #region status
// Poll by the XRP Ledger transaction hash until the swap reaches a final status.
const status = await sodax.swaps.getDetailedStatus({
  srcChainKey: ChainKeys.XRP_MAINNET,
  srcTxHash: srcTxId,
});
// #endregion status

console.log(status);

// Built in the earlier steps; declared here so the shown regions compile.
declare const sodax: Sodax;
declare const walletProvider: IXrpWalletProvider;
declare const xrp: XToken;
declare const usdcArb: XToken;
declare const recipient: string;
declare const srcTxId: string;
