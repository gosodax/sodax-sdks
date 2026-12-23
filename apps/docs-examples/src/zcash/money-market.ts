import { ChainKeys, type IZcashWalletProvider, type Sodax, type XToken } from '@sodax/sdk';

// #region supply
// find() returns XToken | undefined, so narrow before using the address
const zcashTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.ZCASH_MAINNET);
const zec = zcashTokens.find(t => t.symbol === 'ZEC');
if (!zec) throw new Error('ZEC is not a supported money-market token');

const srcAddress = await walletProvider.getWalletAddress();

const supplyResult = await sodax.moneyMarket.supply({
  params: {
    srcChainKey: ChainKeys.ZCASH_MAINNET,
    srcAddress,
    token: zec.address,
    amount: 10n ** BigInt(zec.decimals), // 1 ZEC
    action: 'supply',
  },
  walletProvider, // IZcashWalletProvider, narrowed by srcChainKey
});

if (!supplyResult.ok) {
  // With a srcTxHash the ZEC was already sent: wait for that deposit, never supply again.
  const srcTxHash = supplyResult.error.context?.srcTxHash;
  if (!srcTxHash) throw new Error(`Supply failed: ${supplyResult.error.code}`);
  const deposit = await sodax.spoke.zcash.waitForDeposit(srcTxHash);
  if (!deposit.ok) throw new Error('Deposit not settled yet: wait again with the same hash', { cause: deposit.error });
}
// #endregion supply

// #region borrow
import { calculateFeeAmount, getUnmetMpcPayoutMinimum } from '@sodax/sdk';

// The payout to Zcash is checked after the partner fee; the SDK refuses one that misses the ZEC payout minimum.
const payout = borrowAmount - calculateFeeAmount(borrowAmount, sodax.moneyMarket.partnerFee);
const unmet = getUnmetMpcPayoutMinimum({ token: zecToken, amount: payout });
if (unmet) throw new Error(`Borrow more: the ${unmet.symbol} payout after the partner fee misses the payout minimum`);

const borrowResult = await sodax.moneyMarket.borrow({
  params: {
    srcChainKey: ChainKeys.ZCASH_MAINNET, // where the caller acts from: a signed message, no Zcash transaction
    srcAddress: zcashAddress,
    token: zecToken.address, // token on the destination network
    amount: borrowAmount,
    action: 'borrow',
    dstChainKey: ChainKeys.ZCASH_MAINNET, // deliver ZEC on Zcash
    dstAddress: zcashAddress,
  },
  walletProvider,
});
// #endregion borrow

console.log(borrowResult);

// Built in the earlier steps; declared here so the shown regions compile.
declare const sodax: Sodax;
declare const walletProvider: IZcashWalletProvider;
declare const zecToken: XToken;
declare const zcashAddress: string;
declare const borrowAmount: bigint;
