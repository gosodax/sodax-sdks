'use client';

import { chainWallets } from '@/chainWallets.js';
import { SuiProvider } from '@/providers/sui/SuiProvider.js';
import { SuiXService } from './SuiXService.js';

export const suiWallets = chainWallets({
  chainType: 'SUI',
  marker: 'sodax:wallets:sui',
  settings: {},
  createService: () => SuiXService.getInstance(),
  displayName: 'Sui',
  Provider: SuiProvider,
});
