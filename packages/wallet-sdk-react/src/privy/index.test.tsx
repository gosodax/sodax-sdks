import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ChainKeys, type EvmChainKey, getEvmChainKeyByChainId } from '@sodax/types';
import { setupPrivySource } from '@/providers/evm/privySource.js';
import { resolveEvmRpcUrls, SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';
import { PRIVY_SPONSORABLE_CHAIN_KEYS } from './constants.js';
import { PrivySponsoredTransactionError as ErrorsClass } from './errors.js';
import {
  PRIVY_SPONSORABLE_CHAIN_KEYS as EXPORTED_CHAIN_KEYS,
  PrivySponsoredTransactionError,
  privy,
  type PrivyOptions,
} from './index.js';
import { createPrivySetup } from './setup.js';

const privyModule = vi.hoisted(() => ({ version: '3.40.0', appIds: [] as string[] }));

vi.mock('@privy-io/react-auth', () => ({
  get VERSION() {
    return privyModule.version;
  },
  PrivyProvider: ({ appId, children }: { appId: string; children?: ReactNode }) => {
    privyModule.appIds.push(appId);
    return children;
  },
  usePrivy: () => ({ ready: false, authenticated: false, user: null, error: null, logout: vi.fn() }),
  useWallets: () => ({ wallets: [], ready: false }),
  useCreateWallet: () => ({ createWallet: vi.fn() }),
  useSendTransaction: () => ({ sendTransaction: vi.fn() }),
  useLogin: () => ({ login: vi.fn() }),
}));

// The real setup, observed: the sponsorGas cases read the chain ids privy() hands it.
vi.mock('./setup.js', async importOriginal => {
  const actual = await importOriginal<typeof import('./setup.js')>();
  return { ...actual, createPrivySetup: vi.fn(actual.createPrivySetup) };
});

const ctx = { rpcUrls: resolveEvmRpcUrls(undefined), getState: vi.fn() };

beforeEach(() => {
  privyModule.version = '3.40.0';
  privyModule.appIds = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('privy()', () => {
  it('returns an independent, frozen, non-plain value that runs nothing until EvmProvider sets it up', () => {
    const source = privy({ appId: 'app' });

    expect(source.kind).toBe('privy');
    expect(Object.isFrozen(source)).toBe(true);
    expect(Object.getPrototypeOf(source)).not.toBe(Object.prototype);
    expect(privy({ appId: 'app' })).not.toBe(source);
    expect(ctx.getState).not.toHaveBeenCalled();
    const setup = setupPrivySource(source, ctx);
    expect(typeof setup?.connector).toBe('function');
    expect(typeof setup?.Host).toBe('function');
  });

  it('hands PrivyProvider a trimmed app id', () => {
    const setup = setupPrivySource(privy({ appId: ' app\n' }), ctx);
    if (!setup) throw new Error('no setup');
    const { Host } = setup;

    render(<Host />);

    expect(privyModule.appIds).toContain('app');
  });

  it('accepts any EVM chain key as the default chain', () => {
    expect(setupPrivySource(privy({ appId: 'app', defaultChain: ChainKeys.HEDERA_MAINNET }), ctx)).toBeDefined();
  });

  describe('never throws on bad input — warns and leaves "Email (Privy)" out', () => {
    it('for an empty app id (an unset env var)', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      const source = privy({ appId: ' ' });

      expect(setupPrivySource(source, ctx)).toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('appId'));
    });

    it('for a non-EVM default chain from an untyped caller', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const options: PrivyOptions = { appId: 'app' };
      Object.defineProperty(options, 'defaultChain', { value: ChainKeys.SOLANA_MAINNET, enumerable: true });

      expect(setupPrivySource(privy(options), ctx)).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('defaultChain'));
    });

    it('for a Privy older than the tested floor', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      privyModule.version = '3.39.2';

      expect(setupPrivySource(privy({ appId: 'app' }), ctx)).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('3.39.2'));
    });
  });

  describe('sponsorGas', () => {
    /** The sponsored chain ids `privy()` hands the setup once EvmProvider sets the source up. */
    function sponsoredChainIds(options: PrivyOptions): ReadonlySet<number> | undefined {
      vi.mocked(createPrivySetup).mockClear();
      expect(setupPrivySource(privy(options), ctx)).toBeDefined();
      return vi.mocked(createPrivySetup).mock.lastCall?.[3];
    }

    it('warns about a key that is not sponsorable and still returns the Privy source', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      const ids = sponsoredChainIds({ appId: 'app', sponsorGas: ['nope' as EvmChainKey] });

      expect(warn.mock.calls).toEqual([
        ["[wallet-sdk-react/privy] privy(): sponsorGas 'nope' is not a sponsorable chain and is ignored."],
      ]);
      expect(ids).toEqual(new Set());
    });

    it('with true, sponsors every sponsorable chain', () => {
      const expected = new Set(
        SODAX_EVM_CHAINS.filter(chain => {
          const key = getEvmChainKeyByChainId(chain.id);
          return key !== undefined && PRIVY_SPONSORABLE_CHAIN_KEYS.includes(key);
        }).map(chain => chain.id),
      );
      expect(expected.size).toBeGreaterThan(0);

      expect(sponsoredChainIds({ appId: 'app', sponsorGas: true })).toEqual(expected);
    });

    it('without the option, sponsors nothing', () => {
      expect(sponsoredChainIds({ appId: 'app' })).toEqual(new Set());
    });

    it('drops a chain that is not in the sponsorable list, with one warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      expect(sponsoredChainIds({ appId: 'app', sponsorGas: [ChainKeys.SONIC_MAINNET] })).toEqual(new Set());
      expect(warn).toHaveBeenCalledOnce();
    });

    it('exports PrivySponsoredTransactionError from errors.ts', () => {
      expect(PrivySponsoredTransactionError).toBe(ErrorsClass);
    });

    it('exports the frozen sponsorable chain list from constants.ts', () => {
      expect(EXPORTED_CHAIN_KEYS).toBe(PRIVY_SPONSORABLE_CHAIN_KEYS);
      expect(Object.isFrozen(EXPORTED_CHAIN_KEYS)).toBe(true);
    });
  });
});
