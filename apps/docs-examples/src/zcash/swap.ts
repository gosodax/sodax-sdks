import { ChainKeys, type IZcashWalletProvider, type Sodax, type XToken } from '@sodax/sdk';
import { resumeSwap } from '../mpc-relay/recover.js';

// #region quote
import type { SolverIntentQuoteRequest } from '@sodax/sdk';

// Quote: 0.05 ZEC on Zcash -> USDC on Arbitrum. Amounts are in the token's smallest unit.
const amount = (5n * 10n ** BigInt(zec.decimals)) / 100n;

const quoteResult = await sodax.swaps.getQuote({
  token_src: zec.address,
  token_dst: usdcArb.address,
  token_src_blockchain_id: ChainKeys.ZCASH_MAINNET,
  token_dst_blockchain_id: ChainKeys.ARBITRUM_MAINNET,
  amount,
  quote_type: 'exact_input',
} satisfies SolverIntentQuoteRequest);

if (!quoteResult.ok) throw new Error('No quote', { cause: quoteResult.error });
const minOutputAmount = (quoteResult.value.quoted_amount * 99n) / 100n; // your slippage policy
// #endregion quote

// #region swap
import type { CreateIntentParams } from '@sodax/sdk';

// An intent from Zcash cannot be cancelled, only expire, so it always needs a deadline.
const deadlineResult = await sodax.swaps.getSwapDeadline(3600n); // one hour from now; must outlast relay settlement plus the fill
if (!deadlineResult.ok) throw new Error('Deadline lookup failed', { cause: deadlineResult.error });

const params: CreateIntentParams<typeof ChainKeys.ZCASH_MAINNET> = {
  inputToken: zec.address,
  outputToken: usdcArb.address,
  inputAmount: amount,
  minOutputAmount,
  deadline: deadlineResult.value,
  allowPartialFill: false, // refused to or from Zcash
  srcChainKey: ChainKeys.ZCASH_MAINNET,
  dstChainKey: ChainKeys.ARBITRUM_MAINNET,
  srcAddress: await walletProvider.getWalletAddress(), // the t1… address that pays
  dstAddress: recipient, // recipient on the destination network
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
};

const swapResult = await sodax.swaps.swap({ params, walletProvider });

if (!swapResult.ok) {
  const srcTxHash = swapResult.error.context?.srcTxHash;
  // ZEC already left the wallet: resume that deposit, never swap again.
  if (srcTxHash) await resumeSwap(sodax, 'zcash', srcTxHash);
  else throw new Error(`Swap failed: ${swapResult.error.code}`);
}
// #endregion swap

// #region status
// Poll by the Zcash transaction ID until the swap reaches a final status.
const status = await sodax.swaps.getDetailedStatus({
  srcChainKey: ChainKeys.ZCASH_MAINNET,
  srcTxHash: srcTxId,
});
// #endregion status

console.log(status);

// Built in the earlier steps; declared here so the shown regions compile.
declare const sodax: Sodax;
declare const walletProvider: IZcashWalletProvider;
declare const zec: XToken;
declare const usdcArb: XToken;
declare const recipient: string;
declare const srcTxId: string;
