import 'dotenv/config';
import { Sodax, ChainKeys, SolverIntentStatusCode, type CreateIntentParams, type Hex } from '@sodax/sdk';
import { EvmWalletProvider } from '@sodax/wallet-sdk-core';
import { chains, features } from '@sodax/sdk/all';

/**
 * Accept a deposit from another chain: the user pays USDT on Arbitrum, your app receives USDC on Base.
 * The SDK README excerpts this file; keep the two in step.
 *
 * Usage:
 *   EVM_PRIVATE_KEY=0x… DEPOSIT_RECIPIENT=0x… SODAX_API_KEY=… pnpm any-chain-deposit
 *
 * Swap the chain keys and token symbols for any other pair with an EVM source chain. A non-EVM source
 * needs that chain's wallet provider and may need extra steps first (e.g. a Stellar trustline).
 */

const APP_CHAIN = ChainKeys.BASE_MAINNET;
const USER_CHAIN = ChainKeys.ARBITRUM_MAINNET;
const SLIPPAGE_BPS = 100n; // 1%
const BPS = 10_000n;
const POLL_INTERVAL_MS = 5_000;
const MAX_POLLS = 60;
const MAX_NOT_FOUND = 3;

const isHex = (value: string | undefined): value is Hex => value?.startsWith('0x') === true;

const privateKey = process.env.EVM_PRIVATE_KEY;
const depositRecipient = process.env.DEPOSIT_RECIPIENT; // the address your app credits on Base
if (!isHex(privateKey) || !isHex(depositRecipient)) {
  throw new Error('Set EVM_PRIVATE_KEY and DEPOSIT_RECIPIENT (both 0x-prefixed)');
}

const sodax = new Sodax({ chains, features, apiKey: process.env.SODAX_API_KEY });

// A key here is for a server or a script. In a browser, pass the user's walletClient / publicClient instead.
const wallet = new EvmWalletProvider({ privateKey, chainId: USER_CHAIN });

const inputToken = sodax.config.spokeChainConfig[USER_CHAIN].supportedTokens.USDT.address;
const outputToken = sodax.config.spokeChainConfig[APP_CHAIN].supportedTokens.USDC.address;
const inputAmount = 25_000_000n; // 25 USDT (6 decimals)

// 1. Quote: free, signs nothing.
const quote = await sodax.swaps.getQuote({
  token_src: inputToken,
  token_dst: outputToken,
  token_src_blockchain_id: USER_CHAIN,
  token_dst_blockchain_id: APP_CHAIN,
  amount: inputAmount,
  quote_type: 'exact_input',
});
if (!quote.ok) throw new Error(`Quote failed: ${quote.error.detail.code}`);

const deadline = await sodax.swaps.getSwapDeadline(300n); // valid for 5 minutes
if (!deadline.ok) throw new Error('Could not get a deadline');

// 2. One intent: USDT on Arbitrum in, USDC on Base out, delivered to your app's recipient.
const params: CreateIntentParams<typeof USER_CHAIN> = {
  inputToken,
  outputToken,
  inputAmount,
  minOutputAmount: (quote.value.quoted_amount * (BPS - SLIPPAGE_BPS)) / BPS,
  deadline: deadline.value,
  allowPartialFill: false,
  srcChainKey: USER_CHAIN,
  dstChainKey: APP_CHAIN,
  srcAddress: await wallet.getWalletAddress(),
  dstAddress: depositRecipient,
  data: '0x',
};

// 3. Approve the token if needed, then sign and submit. Solvers fill it; no bridge to run.
const result = await sodax.swaps.swapWithApproval({ params, walletProvider: wallet });
if (!result.ok) throw new Error(`Deposit failed: ${result.error.code}`);

const intentTxHash = result.value.intentDeliveryInfo.dstTxHash;
if (!isHex(intentTxHash)) throw new Error(`Unexpected hub tx hash: ${intentTxHash}`);
console.log('Intent created on the hub:', intentTxHash);

// 4. Wait for a solver to fill it. NOT_FOUND can come back for the first polls, so it is not terminal.
async function waitForFill(intentTxHash: Hex): Promise<string> {
  let notFound = 0;
  for (let poll = 0; poll < MAX_POLLS; poll++) {
    const status = await sodax.swaps.getStatus({ intent_tx_hash: intentTxHash });
    if (status.ok) {
      const { status: code, fill_tx_hash } = status.value;
      if (code === SolverIntentStatusCode.SOLVED && fill_tx_hash) return fill_tx_hash;
      if (code === SolverIntentStatusCode.FAILED) throw new Error('Intent failed: do not credit');
      notFound = code === SolverIntentStatusCode.NOT_FOUND ? notFound + 1 : 0;
      if (notFound >= MAX_NOT_FOUND) throw new Error(`Intent not found after ${MAX_NOT_FOUND} polls`);
    }
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`Intent still unsettled after ${MAX_POLLS} polls: do not credit yet`);
}

const fillTxHash = await waitForFill(intentTxHash);
console.log('Solved. Fill tx:', fillTxHash);

// 5. Credit only once the USDC has landed on Base.
const delivery = await sodax.swaps.waitForIntentDelivery({ chainId: APP_CHAIN, fillTxHash });
if (!delivery.ok) throw new Error('Delivery not confirmed: do not credit yet');

console.log('Delivered on Base:', delivery.value.dstTxHash, '— safe to credit', depositRecipient);
