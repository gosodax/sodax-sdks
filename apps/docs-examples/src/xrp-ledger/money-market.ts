import { ChainKeys, type IXrpWalletProvider, type Sodax } from '@sodax/sdk';

// #region supply
// find() returns XToken | undefined, so narrow before using the address
const xrpTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.XRP_MAINNET);
const xrp = xrpTokens.find(t => t.symbol === 'XRP');
if (!xrp) throw new Error('XRP is not a supported money-market token');

const srcAddress = await walletProvider.getWalletAddress();

const supplyResult = await sodax.moneyMarket.supply({
  params: {
    srcChainKey: ChainKeys.XRP_MAINNET,
    srcAddress,
    token: xrp.address,
    amount: 20n * 10n ** BigInt(xrp.decimals), // 20 XRP
    action: 'supply',
  },
  walletProvider, // IXrpWalletProvider, narrowed by srcChainKey
});

if (!supplyResult.ok) {
  // With a srcTxHash the payment was already sent: wait for that deposit, never supply again.
  const srcTxHash = supplyResult.error.context?.srcTxHash;
  if (!srcTxHash) throw new Error(`Supply failed: ${supplyResult.error.code}`, { cause: supplyResult.error });
  const deposit = await sodax.spoke.xrp.waitForDeposit(srcTxHash);
  if (!deposit.ok) throw new Error('Deposit not settled yet: wait again with the same hash', { cause: deposit.error });
}
// #endregion supply

// #region borrow
const usdc = xrpTokens.find(t => t.symbol === 'USDC');
if (!usdc) throw new Error('USDC is not a supported money-market token');

const borrowResult = await sodax.moneyMarket.borrow({
  params: {
    srcChainKey: ChainKeys.XRP_MAINNET, // where the user acts from: a signed message, no XRP Ledger transaction
    srcAddress,
    token: usdc.address, // token on the destination network
    amount: 5n * 10n ** BigInt(usdc.decimals), // 5 USDC
    action: 'borrow',
    dstChainKey: ChainKeys.XRP_MAINNET, // deliver USDC on XRP Ledger
    dstAddress: srcAddress, // needs a USDC trustline
  },
  walletProvider,
});
if (!borrowResult.ok) throw new Error(`Borrow failed: ${borrowResult.error.code}`, { cause: borrowResult.error });
// #endregion borrow

// Built in the earlier steps; declared here so the shown regions compile.
declare const sodax: Sodax;
declare const walletProvider: IXrpWalletProvider;
