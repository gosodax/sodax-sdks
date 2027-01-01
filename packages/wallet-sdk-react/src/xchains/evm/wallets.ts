'use client';

import { chainWallets } from '@/chainWallets.js';
import { EvmProvider } from '@/providers/evm/EvmProvider.js';
import { EvmXService } from './EvmXService.js';

export const evmWallets = chainWallets({
  chainType: 'EVM',
  marker: 'sodax:wallets:evm',
  settings: {},
  createService: () => EvmXService.getInstance(),
  displayName: 'EVM',
  Provider: EvmProvider,
});
