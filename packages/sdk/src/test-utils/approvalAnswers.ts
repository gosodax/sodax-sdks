import { ChainKeys } from '@sodax/types';
import { type Mock, vi } from 'vitest';
import type { SpokeService } from '../shared/services/spoke/SpokeService.js';

/** One chain key per approval answer: the hub's, the one every EVM spoke shares, and Stellar's. */
const ANSWERING = [ChainKeys.SONIC_MAINNET, ChainKeys.ARBITRUM_MAINNET, ChainKeys.STELLAR_MAINNET] as const;

/**
 * Stubs one approval question on every chain that answers it, as a single mock. A feature asks the chain's answer
 * with `{ chainKey, token, amount, owner, spender }`, where only a hub request names its spender.
 */
export function stubApproval(spoke: SpokeService, question: 'isGranted' | 'grant' | 'buildGrantTxs'): Mock {
  const stub = vi.fn();
  for (const chainKey of ANSWERING) {
    const { approval } = spoke.ask(chainKey);
    if (approval) vi.spyOn(approval, question).mockImplementation(stub);
  }
  return stub;
}
