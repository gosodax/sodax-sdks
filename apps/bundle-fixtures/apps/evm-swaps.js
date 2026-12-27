import { ChainKeys, isListedChainKey, Sodax, spokeChainConfig } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodax = new Sodax({ chains: { evm }, features: { swaps } });
const usdcOn = chainKey => spokeChainConfig[chainKey].supportedTokens.USDC.address;

globalThis.fixture = {
  started: isListedChainKey(sodax, ChainKeys.BSC_MAINNET) && !isListedChainKey(sodax, ChainKeys.SOLANA_MAINNET),
  // A destination is data: this app quotes a swap that pays out on Solana and holds nothing of Solana.
  quoteToSolana: amount =>
    sodax.swaps.getQuote({
      token_src: usdcOn(ChainKeys.BSC_MAINNET),
      token_src_blockchain_id: ChainKeys.BSC_MAINNET,
      token_dst: usdcOn(ChainKeys.SOLANA_MAINNET),
      token_dst_blockchain_id: ChainKeys.SOLANA_MAINNET,
      amount,
      quote_type: 'exact_input',
    }),
};
