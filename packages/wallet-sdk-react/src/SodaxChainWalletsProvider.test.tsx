import { act, cleanup, render, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChainKeys } from '@sodax/types';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chainRegistry } from './chainRegistry.js';
import { type SodaxChainWallets, walletConfigOf } from './chainWallets.js';
import { useWalletConfig } from './context/index.js';
import { useChainGroups } from './hooks/index.js';
import { SodaxChainWalletsProvider } from './SodaxChainWalletsProvider.js';
import { SodaxWalletProvider } from './SodaxWalletProvider.js';
import type { SodaxWalletConfig } from './types/config.js';
import { useXWalletStore } from './useXWalletStore.js';
import { bitcoinWallets } from './xchains/bitcoin/wallets.js';
import { evmWallets } from './xchains/evm/wallets.js';
import { solanaWallets } from './xchains/solana/wallets.js';
import { stacksWallets } from './xchains/stacks/wallets.js';
import { stellarWallets } from './xchains/stellar/wallets.js';
import { suiWallets } from './xchains/sui/wallets.js';
import { tronWallets } from './xchains/tron/wallets.js';

const initial = useXWalletStore.getState();
const STACKS_CONNECTION = {
  xAccount: { address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7', xChainType: 'STACKS' as const },
  xConnectorId: 'LeatherProvider',
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  useXWalletStore.setState(initial, true);
  vi.restoreAllMocks();
});

const withQueryClient = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('SodaxChainWalletsProvider', () => {
  it('enables what SodaxWalletProvider enables for the same chain types and settings', () => {
    const evm = { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'https://base.example' } }, persistKey: 'my-app' };
    const config: SodaxWalletConfig = { EVM: evm, SUI: {}, SOLANA: { autoConnect: false }, STACKS: {}, TRON: {} };
    const wallets: SodaxChainWallets = {
      EVM: evmWallets.with(evm),
      SUI: suiWallets,
      SOLANA: solanaWallets.with({ autoConnect: false }),
      STACKS: stacksWallets,
      TRON: tronWallets,
    };
    const mounted = (provider: (children: ReactNode) => ReactNode) => {
      let config: SodaxWalletConfig | undefined;
      const Probe = () => {
        config = useWalletConfig();
        return null;
      };
      const { unmount } = render(withQueryClient(provider(<Probe />)));
      const { enabledChains, xServices, xConnectorsByChain, chainActions, walletConfig } = useXWalletStore.getState();
      unmount();
      useXWalletStore.setState(initial, true);
      return {
        config,
        walletConfig,
        enabledChains,
        xServices,
        // As a set: every mount of dApp Kit in one page registers the Slush web wallet again.
        connectors: Object.entries(xConnectorsByChain).map(([chain, list]) => [
          chain,
          [...new Set(list.map(({ id }) => id))],
        ]),
        actions: Object.entries(chainActions).map(([chain, actions]) => [chain, Object.keys(actions)]),
      };
    };

    const v2 = mounted(children => <SodaxWalletProvider config={config}>{children}</SodaxWalletProvider>);
    const listed = mounted(children => (
      <SodaxChainWalletsProvider wallets={wallets}>{children}</SodaxChainWalletsProvider>
    ));

    expect(listed).toEqual(v2);
    expect(listed.enabledChains).toEqual(['EVM', 'SUI', 'SOLANA', 'STACKS', 'TRON']);
    expect(listed.actions.map(([chain]) => chain)).toEqual(expect.arrayContaining(['EVM', 'SUI', 'SOLANA', 'STACKS']));
  });

  it('enables only the chain types listed, and skips a slot set to undefined', () => {
    const { result } = renderHook(() => useChainGroups(), {
      wrapper: ({ children }) =>
        withQueryClient(
          <SodaxChainWalletsProvider wallets={{ BITCOIN: bitcoinWallets, EVM: undefined }}>
            {children}
          </SodaxChainWalletsProvider>,
        ),
    });

    expect(result.current.map(({ chainType, displayName }) => [chainType, displayName])).toEqual([
      ['BITCOIN', 'Bitcoin'],
    ]);
    expect(useXWalletStore.getState().walletConfig).toEqual({ BITCOIN: {} });
  });

  it('restores a stored connection of a listed chain type and drops one of a chain type that is not listed', async () => {
    localStorage.setItem(
      'xwagmi-store',
      JSON.stringify({
        state: {
          xConnections: {
            STACKS: STACKS_CONNECTION,
            TRON: { xAccount: { address: 'T1', xChainType: 'TRON' }, xConnectorId: 'tronlink' },
          },
          userDisconnected: {},
        },
        version: 0,
      }),
    );
    await act(async () => {
      await useXWalletStore.persist.rehydrate();
    });

    render(
      withQueryClient(
        <SodaxChainWalletsProvider wallets={{ STACKS: stacksWallets }}>{null}</SodaxChainWalletsProvider>,
      ),
    );

    const { xConnections, walletProviders } = useXWalletStore.getState();
    expect(xConnections).toEqual({ STACKS: STACKS_CONNECTION });
    expect(await walletProviders.STACKS?.getWalletAddress()).toBe(STACKS_CONNECTION.xAccount.address);
  });

  it('runs the reconnect of each listed chain type once, and warns when it fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reconnect = vi.fn(() => Promise.reject(new Error('locked')));
    await act(async () => {
      render(
        withQueryClient(
          <SodaxChainWalletsProvider wallets={{ TRON: { ...tronWallets, reconnect } }}>
            {null}
          </SodaxChainWalletsProvider>,
        ),
      );
    });

    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[wallet-sdk-react] Tron reconnect failed:', new Error('locked'));
    expect(stellarWallets.reconnect).toBeDefined();
    expect(chainRegistry.INJECTIVE.reconnect).toBeDefined();
  });
});

describe('the entries', () => {
  it('sit under their own chain type in the registry, with a marker of their own', () => {
    const entries = Object.entries(chainRegistry);
    expect(entries.map(([slot]) => slot)).toEqual(entries.map(([, entry]) => entry.chainType));
    expect(entries.map(([slot]) => `sodax:wallets:${slot.toLowerCase()}`)).toEqual(
      entries.map(([, entry]) => entry.marker),
    );
  });

  it('merge settings given with .with(), and leave the entry it is called on as it was', () => {
    const named = evmWallets.with({ persistKey: 'my-app', ssr: false });
    expect(named.with({ ssr: true }).settings).toEqual({ persistKey: 'my-app', ssr: true });
    expect(named.settings).toEqual({ persistKey: 'my-app', ssr: false });
    expect(evmWallets.settings).toEqual({});
  });
});

/** What a JavaScript caller can pass: the compiler refuses all of it. */
const untyped = (value: unknown): SodaxChainWallets => JSON.parse(JSON.stringify(value ?? null));

describe('a value that is not an entry', () => {
  it.each<[string, () => SodaxChainWallets, string]>([
    ['a v2 settings object', () => untyped({ SOLANA: { autoConnect: true } }), 'wallets={{ SOLANA: solanaWallets }}'],
    ['a slot in lower case', () => untyped({ evm: {} }), 'wallets={{ EVM: evmWallets }}'],
    ['no `wallets` at all', () => untyped(undefined), 'wallets={{ EVM: evmWallets }}'],
    // @ts-expect-error an entry sits under its own chain type
    ['an entry under another slot', () => ({ EVM: solanaWallets }), 'wallets={{ EVM: evmWallets }}'],
  ])('is refused with what to write: %s', (_, wallets, fix) => {
    expect(() => walletConfigOf(wallets())).toThrow(fix);
  });
});

/** Compiled, never run. */
export const rejectedByTheCompiler = (children: ReactNode) => [
  // @ts-expect-error a v2 settings object is not an entry
  <SodaxChainWalletsProvider key="1" wallets={{ EVM: { ssr: true } }} children={children} />,
  // @ts-expect-error `EVM_` is no chain type
  <SodaxChainWalletsProvider key="2" wallets={{ EVM_: evmWallets }} children={children} />,
  // @ts-expect-error `wallets` is required
  <SodaxChainWalletsProvider key="3" children={children} />,
  // @ts-expect-error a setting of another chain type
  solanaWallets.with({ persistKey: 'my-app' }),
  // @ts-expect-error an entry is not a v2 settings object
  <SodaxWalletProvider key="4" config={{ EVM: evmWallets }} children={children} />,
];
