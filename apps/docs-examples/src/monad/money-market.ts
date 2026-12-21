import type { IEvmWalletProvider } from '@sodax/sdk';

// #region supply
import { ChainKeys, Sodax } from '@sodax/sdk';

const sodax = new Sodax();

// find() returns XToken | undefined, so narrow before using the address
const monadTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.MONAD_MAINNET);
const usdc = monadTokens.find(t => t.symbol === 'USDC');
if (!usdc) throw new Error('USDC is not a supported money-market token on Monad');

const userMonadAddress = await walletProvider.getWalletAddress();

// A plain ERC-20 transfer to a relay deposit address: no approval step
const supplyResult = await sodax.moneyMarket.supply({
  params: {
    srcChainKey: ChainKeys.MONAD_MAINNET,
    srcAddress: userMonadAddress,
    token: usdc.address,
    amount: 100n * 10n ** BigInt(usdc.decimals), // 100 USDC
    action: 'supply',
  },
  walletProvider, // IEvmWalletProvider, narrowed by srcChainKey
});
// #endregion supply

// #region borrow
// The user signs a message; nothing is sent on Monad for this step
const borrowResult = await sodax.moneyMarket.borrow({
  params: {
    srcChainKey: ChainKeys.MONAD_MAINNET, // where the caller acts from
    srcAddress: userMonadAddress,
    token: usdc.address, // token on the destination network
    amount: 50n * 10n ** BigInt(usdc.decimals), // 50 USDC
    action: 'borrow',
    dstChainKey: ChainKeys.MONAD_MAINNET, // deliver on Monad
    dstAddress: userMonadAddress,
  },
  walletProvider,
});

if (borrowResult.ok) {
  // From Monad there is no source tx: keep the relay's trackingId instead
  const { trackingId, dstChainTxHash } = borrowResult.value;
  console.log('Borrowed. Tracking id:', trackingId, 'payout tx:', dstChainTxHash);
}
// #endregion borrow

console.log(supplyResult.ok);

// Built in the earlier steps; declared here so the shown regions compile.
declare const walletProvider: IEvmWalletProvider;
