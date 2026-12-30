import { baseChainInfo, CHAIN_KEYS, ChainKeys, type ChainType } from '@sodax/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { getXService } from '@/actions/index.js';
import { useXWalletStore } from '@/useXWalletStore.js';
import { buildChainGroups, useChainGroups } from './useChainGroups.js';
import { useIsWalletInstalled } from './useIsWalletInstalled.js';
import { useWalletProvider } from './useWalletProvider.js';
import { useXAccount } from './useXAccount.js';
import { useXConnection } from './useXConnection.js';
import { useXConnectors } from './useXConnectors.js';
import { useXDisconnect } from './useXDisconnect.js';
import { useXService } from './useXService.js';
import { useXSignMessage } from './useXSignMessage.js';

/**
 * MPC Bitcoin has no wallet slot of its own, and `baseChainInfo[key].type` hands an app `'BITCOIN_MPC'`,
 * so every hook that takes a chain type has to answer from the Bitcoin slot. Runs on the real store.
 */
const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const MPC_TYPE = baseChainInfo[ChainKeys.BITCOIN_MPC_MAINNET].type;

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('unisat', { getAccounts: async () => [ADDRESS], signMessage: async () => 'signature' });
  useXWalletStore.setState(useXWalletStore.getInitialState(), true);
  useXWalletStore.getState().initChainServices({ BITCOIN: {} });
  useXWalletStore.getState().setXConnection('BITCOIN', {
    xAccount: { address: ADDRESS, xChainType: 'BITCOIN' },
    xConnectorId: 'unisat',
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe("wallet hooks given MPC Bitcoin's own chain type", () => {
  it.each<[string, (chainType: ChainType) => unknown]>([
    ['useXConnection', xChainType => useXConnection({ xChainType })],
    ['useXAccount', xChainType => useXAccount({ xChainType })],
    ['useWalletProvider', xChainType => useWalletProvider({ xChainType })],
    ['useXConnectors', xChainType => useXConnectors({ xChainType })],
    ['useIsWalletInstalled', chainType => useIsWalletInstalled({ chainType })],
    ['useXService', xChainType => useXService({ xChainType })],
    ['getXService', getXService],
  ])('%s answers from the Bitcoin slot', (_name, read) => {
    const bitcoin = renderHook(() => read('BITCOIN')).result.current;
    expect(bitcoin).toBeTruthy();

    expect(renderHook(() => read(MPC_TYPE)).result.current).toBe(bitcoin);
    expect(warn).not.toHaveBeenCalled();
  });

  it('useXSignMessage signs with the Bitcoin wallet', async () => {
    const { result } = renderHook(() => useXSignMessage(), { wrapper });

    expect(await act(() => result.current.mutateAsync({ xChainType: MPC_TYPE, message: 'hi' }))).toBe('signature');
  });

  it('useXDisconnect disconnects the Bitcoin wallet', async () => {
    const { result } = renderHook(() => useXDisconnect());

    await act(() => result.current({ xChainType: MPC_TYPE }));

    expect(useXWalletStore.getState().xConnections.BITCOIN).toBeUndefined();
  });

  it('leaves every other chain type on its own slot', () => {
    expect(renderHook(() => useXConnection({ xChainType: 'EVM' })).result.current).toBeUndefined();
    expect(renderHook(() => useXService({ xChainType: 'EVM' })).result.current).toBeUndefined();
  });
});

describe('useChainGroups', () => {
  it('shows one Bitcoin group, covering both Bitcoin chains', () => {
    const { result } = renderHook(() => useChainGroups());

    expect(result.current).toHaveLength(1);
    expect(result.current[0]).toMatchObject({
      chainType: 'BITCOIN',
      chainIds: [ChainKeys.BITCOIN_MAINNET, ChainKeys.BITCOIN_MPC_MAINNET],
      isConnected: true,
    });
  });

  it('keeps the EVM group to EVM chains', () => {
    expect(buildChainGroups(['EVM'], {})[0]?.chainIds).toEqual(CHAIN_KEYS.filter(k => baseChainInfo[k].type === 'EVM'));
  });
});
