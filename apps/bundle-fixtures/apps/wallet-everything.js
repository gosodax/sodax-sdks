import { SodaxWalletProvider, useEnabledChains } from '@sodax/wallet-sdk-react';
import { createElement } from 'react';
import { mount } from '../mount.js';

// The v2 provider, which has the code of every chain type and enables the ones in `config`.
function App() {
  const enabled = useEnabledChains().join();
  globalThis.fixture = { started: enabled === 'EVM,STACKS' };
  return null;
}

mount(createElement(SodaxWalletProvider, { config: { EVM: {}, STACKS: {} } }, createElement(App)));
