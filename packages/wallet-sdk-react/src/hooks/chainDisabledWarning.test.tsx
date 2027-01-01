import { ChainKeys } from '@sodax/types';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { chainRegistry } from '@/chainRegistry.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { useWalletProvider } from './useWalletProvider.js';
import { useXConnectors } from './useXConnectors.js';

/**
 * Children render before the parent effect fills `enabledChains`, so warning then would use up the one-shot. That
 * one-shot cannot be reset, so each case uses its own chain type.
 */
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  useXWalletStore.setState({ walletConfig: undefined, enabledChains: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const notEnabled = (): string[] =>
  warn.mock.calls.map(([first]) => String(first)).filter(message => message.includes('is not enabled'));

/** Post-init store state: config captured, EVM enabled, nothing else. */
const initialized = () => useXWalletStore.setState({ walletConfig: { EVM: {} }, enabledChains: ['EVM'] });

describe('chain-disabled warning', () => {
  // Asserted on both sides of init: the counts alone are equal whether or not the guard is there,
  // so only the ordering distinguishes a warning saved from a warning already spent.
  it('is silent on the first render, before initChainServices has run, without burning the one-shot', () => {
    renderHook(() => useWalletProvider({ xChainType: 'NEAR' })); // the mount-race render
    renderHook(() => useXConnectors({ xChainType: 'STACKS' }));
    expect(notEnabled()).toHaveLength(0);

    initialized();
    renderHook(() => useWalletProvider({ xChainType: 'NEAR' })); // a real misconfiguration
    renderHook(() => useXConnectors({ xChainType: 'STACKS' }));
    expect(notEnabled()).toHaveLength(2);
  });

  it('stays silent once the chain is enabled', () => {
    initialized();

    renderHook(() => useWalletProvider({ xChainId: ChainKeys.BASE_MAINNET }));
    renderHook(() => useXConnectors({ xChainType: 'EVM' }));

    expect(notEnabled()).toHaveLength(0);
  });

  it('reports a genuinely missing chain once per hook after init', () => {
    initialized();

    for (let render = 0; render < 2; render++) {
      renderHook(() => useWalletProvider({ xChainType: 'SUI' }));
      renderHook(() => useXConnectors({ xChainType: 'SUI' }));
    }

    const messages = notEnabled();
    expect(messages).toHaveLength(2);
    expect(messages.some(message => message.startsWith('[useWalletProvider]'))).toBe(true);
    expect(messages.some(message => message.startsWith('[useXConnectors]'))).toBe(true);
  });
});

describe('initChainServices', () => {
  // The fix reads `walletConfig` as the "init has run" signal, so that has to be what it means.
  it('sets walletConfig alongside enabledChains', () => {
    expect(useXWalletStore.getState().walletConfig).toBeUndefined();

    useXWalletStore.getState().initChainServices({ EVM: {} }, chainRegistry);

    expect(useXWalletStore.getState().walletConfig).toBeDefined();
    expect(useXWalletStore.getState().enabledChains).toContain('EVM');
  });
});
