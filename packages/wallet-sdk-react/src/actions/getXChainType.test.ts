import { ChainKeys } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { getXChainType, toWalletChainType } from './getXChainType.js';

describe('getXChainType', () => {
  it('resolves MPC Bitcoin to the Bitcoin wallet slot, so one connection serves both Bitcoin chains', () => {
    expect(getXChainType(ChainKeys.BITCOIN_MPC_MAINNET)).toBe('BITCOIN');
    expect(getXChainType(ChainKeys.BITCOIN_MAINNET)).toBe('BITCOIN');
    expect(toWalletChainType('BITCOIN_MPC')).toBe('BITCOIN');
  });

  it('leaves every other chain on its own type', () => {
    expect(getXChainType(ChainKeys.CARDANO_MAINNET)).toBe('CARDANO');
    expect(getXChainType(ChainKeys.ARBITRUM_MAINNET)).toBe('EVM');
    expect(getXChainType(undefined)).toBeUndefined();
  });
});
