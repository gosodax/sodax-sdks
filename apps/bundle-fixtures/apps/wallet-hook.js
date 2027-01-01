import { useXAccount } from '@sodax/wallet-sdk-react';
import { createElement } from 'react';
import { mount } from '../mount.js';

// React, React Query and one hook: what every app with SODAX wallets holds before it lists a chain type.
function App() {
  const { address } = useXAccount({ xChainType: 'EVM' });
  globalThis.fixture = { started: address === undefined };
  return null;
}

mount(createElement(App));
