import { baseChainInfo, type SpokeChainKey, type XToken } from '@sodax/types';

export { sortConnectors, type SortConnectorsOptions } from './sortConnectors.js';
export {
  getEntryDefaults,
  getRpcUrl,
  resolveEvmDefaults,
  type WalletDefaultsByKey,
} from './walletRpcConfig.js';

const nativeTokenAddresses = {
  iconContract: 'cx0000000000000000000000000000000000000000',
  iconAccount: 'hx0000000000000000000000000000000000000000',
  evm: '0x0000000000000000000000000000000000000000',
  injective: 'inj',
  sui: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
  solana: '11111111111111111111111111111111',
  stellar: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
  stacks: 'ST000000000000000000002AMW42H.nativetoken',
  bitcoin: '0:0',
};

export const isNativeToken = (xToken: XToken): boolean => Object.values(nativeTokenAddresses).includes(xToken.address);

export const getWagmiChainId = (xChainId: SpokeChainKey): number => {
  const chainId = baseChainInfo[xChainId].chainId;
  if (typeof chainId !== 'number') {
    throw new Error(`[wallet-sdk-react] getWagmiChainId: expected numeric chainId, got ${typeof chainId}`);
  }
  return chainId;
};
