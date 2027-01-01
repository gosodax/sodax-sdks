import { SodaxChainWalletsProvider, useEnabledChains } from '@sodax/wallet-sdk-react';
import { evmWallets } from '@sodax/wallet-sdk-react/xchains/evm';
import { createElement } from 'react';
import { mount } from '../mount.js';

function App() {
  const enabled = useEnabledChains().join();
  globalThis.fixture = { started: enabled === 'EVM' };
  return null;
}

mount(createElement(SodaxChainWalletsProvider, { wallets: { EVM: evmWallets } }, createElement(App)));
