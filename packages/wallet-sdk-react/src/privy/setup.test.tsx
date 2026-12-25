import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { sonic } from 'viem/chains';
import { type Config, createConfig, createStorage, http, noopStorage } from 'wagmi';
import { connect } from 'wagmi/actions';
import { resolveEvmRpcUrls } from '@/xchains/evm/EvmXService.js';
import { PrivyBridge } from './PrivyBridge.js';
import { privyConnector } from './privyConnector.js';
import { createPrivySetup } from './setup.js';

const privyProvider = vi.hoisted(() => vi.fn<(props: { children?: ReactNode }) => ReactNode>());
const rejectStart = () => {
  throw new Error('Embedded wallet is only available over HTTPS');
};

// PrivyProvider throwing during render is how Privy 3.40 rejects a plain-http origin or a malformed app id.
vi.mock('@privy-io/react-auth', () => ({
  PrivyProvider: privyProvider,
  usePrivy: vi.fn(),
  useWallets: vi.fn(),
  useCreateWallet: vi.fn(),
  useLogin: vi.fn(),
  VERSION: '3.40.0',
}));

// The real connector, observed: the sponsorship cases read the options it was created with.
vi.mock('./privyConnector.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./privyConnector.js')>();
  return { ...actual, privyConnector: vi.fn(actual.privyConnector) };
});

vi.mock('./PrivyBridge.js', () => ({ PrivyBridge: vi.fn(() => null) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('createPrivySetup', () => {
  it('keeps the app rendering when Privy cannot start, and fails "Email (Privy)" with the cause', async () => {
    privyProvider.mockImplementation(rejectStart);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let config: Config | undefined;
    const setup = createPrivySetup({ appId: 'app' }, sonic.id, {
      rpcUrls: resolveEvmRpcUrls(undefined),
      getState: () => {
        if (!config) throw new Error('config not created');
        return config.state;
      },
    });
    config = createConfig({
      chains: [sonic],
      connectors: [setup.connector],
      multiInjectedProviderDiscovery: false,
      storage: createStorage({ storage: noopStorage }),
      transports: { [sonic.id]: http() },
    });
    const { Host } = setup;

    const { getByText } = render(
      <Host>
        <span>partner app</span>
      </Host>,
    );

    expect(getByText('partner app')).toBeTruthy();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('Privy could not start'), expect.any(Error));
    const [privyConnector] = config.connectors;
    if (!privyConnector) throw new Error('no connector');
    await expect(connect(config, { connector: privyConnector })).rejects.toThrow('only available over HTTPS');
  });

  describe('gas sponsorship', () => {
    const ctx = { rpcUrls: resolveEvmRpcUrls(undefined), getState: vi.fn() };
    const connectorOptions = () => vi.mocked(privyConnector).mock.lastCall?.[0];

    it('hands the connector the sponsored chains and a chain reader', () => {
      const chainIds = new Set([8453]);

      createPrivySetup({ appId: 'app' }, sonic.id, ctx, chainIds);

      expect(connectorOptions()?.sponsorship).toEqual({ chainIds, reads: expect.any(Function) });
      expect(connectorOptions()?.sponsorship?.chainIds).toBe(chainIds);
    });

    it('hands the connector no sponsorship for an empty set', () => {
      createPrivySetup({ appId: 'app' }, sonic.id, ctx, new Set());

      expect(connectorOptions()).not.toHaveProperty('sponsorship');
    });

    it.each([false, true, undefined])('tells the bridge that showWalletUIs is %s', showWalletUIs => {
      privyProvider.mockImplementation(({ children }) => children);
      const { Host } = createPrivySetup({ appId: 'app', showWalletUIs }, sonic.id, ctx);

      render(<Host />);

      expect(vi.mocked(PrivyBridge).mock.lastCall?.[0]).toMatchObject({ showWalletUIs });
    });
  });
});
