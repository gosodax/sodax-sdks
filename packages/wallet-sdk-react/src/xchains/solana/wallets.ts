'use client';

import { chainWallets } from '@/chainWallets.js';
import { SolanaProvider } from '@/providers/solana/SolanaProvider.js';
import { SolanaXService } from './SolanaXService.js';

export const solanaWallets = chainWallets({
  chainType: 'SOLANA',
  marker: 'sodax:wallets:solana',
  settings: {},
  createService: () => SolanaXService.getInstance(),
  displayName: 'Solana',
  Provider: SolanaProvider,
});
