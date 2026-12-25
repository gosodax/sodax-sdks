import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndeterminateOutcomeError } from '@sodax/types';
import {
  type Address,
  type Chain,
  createWalletClient,
  custom,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  erc20Abi,
  getAbiItem,
  getAddress,
  type Hash,
  type Hex,
  InvalidParamsRpcError,
  numberToHex,
  pad,
  parseAbi,
  ProviderDisconnectedError,
  SwitchChainError,
  toHex,
  TransactionRejectedRpcError,
  UserRejectedRequestError,
  zeroHash,
} from 'viem';
import { entryPoint07Abi, entryPoint07Address } from 'viem/account-abstraction';
import { base, mainnet, sonic } from 'viem/chains';
import { type Config, type Connector, createConfig, createConnector, createStorage, http } from 'wagmi';
import { connect, disconnect, getConnectorClient, reconnect, switchChain } from 'wagmi/actions';
import { INTERNAL_CALL_MS, PRIVY_CONNECTOR_ID, RECONNECT_BUDGET_MS, WALLET_MS } from './constants.js';
import { PrivySponsoredTransactionError } from './errors.js';
import { privyConnector } from './privyConnector.js';
import { createPrivyRuntime, type EmbeddedWallet, type PrivySnapshot } from './runtime.js';
import type { SponsoredTransaction } from './sponsorship/sponsoredSend.js';

// Real wagmi config + the real runtime, with the bridge simulated through `runtime.publish` — no Privy import.

const ADDRESS = '0x00000000000000000000000000000000000000aa';
const OTHER = '0x00000000000000000000000000000000000000bb';
const FLAG_KEY = 'sodax.privy.connected';
const SIGN_OUT_KEY = 'sodax.privy.signout';

type RequestArgs = { method: string; params?: unknown };

const loggedOut: PrivySnapshot = {
  ready: true,
  authenticated: false,
  error: null,
  userLoaded: false,
  hasEmbeddedAccount: false,
  embedded: undefined,
  modalOpen: false,
};

const loggedIn = (embedded: EmbeddedWallet): PrivySnapshot => ({
  ...loggedOut,
  authenticated: true,
  userLoaded: true,
  hasEmbeddedAccount: true,
  embedded,
});

type WalletOptions = {
  chainId?: number;
  ignoreSwitch?: boolean;
  signDelayMs?: number;
  /** `getEthereumProvider()` resolves only once this does. */
  providerGate?: Promise<void>;
  /** `wallet.switchChain()` resolves only once this does. */
  switchGate?: Promise<void>;
  /** Answers methods the fake does not handle; return `undefined` to fall through to `unexpected`. */
  respond?: (method: string, params: unknown) => unknown;
};

function fakeWallet(address = ADDRESS, options: WalletOptions = {}) {
  let chainId = options.chainId ?? sonic.id;
  const provider = {
    async request({ method, params }: RequestArgs): Promise<unknown> {
      if (method === 'eth_chainId') return numberToHex(chainId);
      if (method === 'wallet_switchEthereumChain') {
        const [{ chainId: hex }] = params as [{ chainId: string }]; // test double: params shape is ours
        if (!options.ignoreSwitch) chainId = Number(hex);
        return null;
      }
      if (method === 'eth_accounts') return [address];
      if (method === 'personal_sign') {
        await new Promise(resolve => setTimeout(resolve, options.signDelayMs ?? 0));
        return '0x5ig';
      }
      const answer = options.respond?.(method, params);
      if (answer !== undefined) return answer;
      throw new Error(`unexpected ${method}`);
    },
  };
  return {
    address,
    getEthereumProvider: vi.fn(async () => {
      await options.providerGate;
      return provider;
    }),
    switchChain: vi.fn(async () => {
      await options.switchGate;
    }),
  };
}

// Another wallet that is always authorized and answers locally (wagmi's `mock` reads accounts over RPC).
function otherWallet() {
  const provider = {};
  return createConnector(() => ({
    id: 'other',
    name: 'Other wallet',
    type: 'other',
    connect: async () => ({ accounts: [getAddress(OTHER)], chainId: sonic.id }),
    disconnect: async () => undefined,
    getAccounts: async () => [getAddress(OTHER)],
    getChainId: async () => sonic.id,
    getProvider: async () => provider,
    isAuthorized: async () => true,
    onAccountsChanged: () => undefined,
    onChainChanged: () => undefined,
    onDisconnect: () => undefined,
  }));
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function setup({
  storageKey = 'sodax',
  disconnectBehavior,
  sponsorship,
}: {
  storageKey?: string;
  disconnectBehavior?: 'logout' | 'detach';
  sponsorship?: Parameters<typeof privyConnector>[0]['sponsorship'];
} = {}) {
  const runtime = createPrivyRuntime();
  const ops = {
    login: vi.fn(),
    logout: vi.fn(async (): Promise<void> => undefined),
    createWallet: vi.fn(async () => undefined),
    sendSponsoredTransaction: vi.fn(async (): Promise<string> => '0x'),
  };
  runtime.attach(ops);
  let config: Config | undefined;
  const getState = () => {
    if (!config) throw new Error('config not created');
    return config.state;
  };
  const handle = privyConnector({ runtime, getState, defaultChainId: sonic.id, disconnectBehavior, sponsorship });
  config = createConfig({
    chains: [sonic, base],
    connectors: [handle.connector, otherWallet()],
    multiInjectedProviderDiscovery: false,
    storage: createStorage({ key: storageKey, storage: memoryStorage() }),
    transports: { [sonic.id]: http(), [base.id]: http() },
  });
  const find = (id: string): Connector => {
    const found = config?.connectors.find(connector => connector.id === id);
    if (!found) throw new Error(`no ${id} connector`);
    return found;
  };
  return {
    runtime,
    ops,
    config,
    sdkDisconnect: handle.disconnect,
    privy: find(PRIVY_CONNECTOR_ID),
    other: find('other'),
  };
}

async function connected() {
  const context = setup();
  const wallet = fakeWallet();
  context.runtime.publish(loggedIn(wallet));
  await connect(context.config, { connector: context.privy });
  return { ...context, wallet };
}

async function request(connector: Connector, args: RequestArgs): Promise<unknown> {
  // test double: the Connector type erases the provider; ours is the DeferredProvider
  const provider = (await connector.getProvider()) as { request(args: RequestArgs): Promise<unknown> };
  return provider.request(args);
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
/** Lets a chain of provider calls run out (each `settle` drains one round of timers and microtasks). */
const drain = async () => {
  for (let i = 0; i < 5; i++) await settle();
};

// happy-dom caches `localStorage` methods after first use, so a later `Storage.prototype` spy never fires.
function refuseStorageWrites() {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: (key: string) => void items.delete(key),
  });
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('privyConnector — first login', () => {
  it('logs in through the modal, connects on the requested chain and keys the flag by EVM.persistKey', async () => {
    const { runtime, ops, config, privy } = setup({ storageKey: 'partner' });
    const wallet = fakeWallet();
    runtime.publish(loggedOut);
    ops.login.mockImplementation(() => {
      queueMicrotask(() => {
        runtime.publish(loggedIn(wallet));
        runtime.loginCompleted();
      });
    });

    const result = await connect(config, { connector: privy, chainId: base.id });

    expect(ops.login).toHaveBeenCalledOnce();
    expect(result).toEqual({ accounts: [getAddress(ADDRESS)], chainId: base.id });
    expect(await privy.getChainId()).toBe(base.id);
    expect(localStorage.getItem('partner.privy.connected')).toBe('1');
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
  });

  it('rejects as a user rejection only when the user closes the modal', async () => {
    const { runtime, ops, config, privy } = setup();
    runtime.publish(loggedOut);
    ops.login.mockImplementation(() => queueMicrotask(() => runtime.loginFailed('exited_auth_flow')));

    await expect(connect(config, { connector: privy })).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(ops.logout).not.toHaveBeenCalled();
  });

  it("leaves a new user's wallet to Privy's own create-on-login instead of creating a second one", async () => {
    const { runtime, ops, config, privy } = setup();
    const wallet = fakeWallet();
    runtime.publish(loggedOut);
    ops.login.mockImplementation(() => {
      queueMicrotask(() => {
        runtime.publish({ ...loggedOut, modalOpen: true });
        // Code accepted: authenticated with no wallet yet, while Privy's modal goes on to create one.
        runtime.publish({ ...loggedOut, authenticated: true, userLoaded: true, modalOpen: true });
      });
    });

    const connecting = connect(config, { connector: privy });
    await vi.waitFor(() => expect(ops.login).toHaveBeenCalled());
    await settle();
    expect(ops.createWallet).not.toHaveBeenCalled();
    runtime.publish(loggedIn(wallet));

    await expect(connecting).resolves.toEqual({ accounts: [getAddress(ADDRESS)], chainId: sonic.id });
    expect(ops.createWallet).not.toHaveBeenCalled();
  });

  it('fails at once when the Privy session ends while the wallet is still missing', async () => {
    const { runtime, ops, config, privy } = setup();
    runtime.publish({ ...loggedOut, authenticated: true, userLoaded: true });
    ops.createWallet.mockImplementation(async () => {
      runtime.publish(loggedOut);
      return undefined;
    });

    await expect(connect(config, { connector: privy })).rejects.toMatchObject({
      name: 'PrivySessionError',
      message: expect.stringContaining('The Privy session has ended.'),
    });
  });

  it('surfaces Privy initialisation errors instead of waiting out a timeout', async () => {
    const { runtime, config, privy } = setup();
    const invalidAppId = new Error('missing_or_invalid_privy_app_id');
    runtime.publish({ ...loggedOut, ready: false, error: invalidAppId });

    await expect(connect(config, { connector: privy })).rejects.toBe(invalidAppId);
  });
});

describe('privyConnector — reconnect', () => {
  it('restores from the localStorage flag alone (wagmi cookie storage lost on browser restart)', async () => {
    const { runtime, ops, config } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish(loggedIn(fakeWallet()));

    const connections = await reconnect(config);

    expect(connections[0]?.connector.id).toBe(PRIVY_CONNECTOR_ID);
    expect(connections[0]?.accounts).toEqual([getAddress(ADDRESS)]);
    expect(ops.login).not.toHaveBeenCalled();
  });

  it('clears the flag without opening the modal when the Privy session has ended', async () => {
    const { runtime, ops, config } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish(loggedOut);

    const connections = await reconnect(config);

    expect(connections.map(c => c.connector.id)).toEqual(['other']);
    expect(ops.login).not.toHaveBeenCalled();
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
  });

  it('bounds the whole restore, not only the ready wait, so other wallets are never held back longer', async () => {
    vi.useFakeTimers();
    const { runtime, config } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish({ ...loggedIn(fakeWallet()), embedded: undefined });

    const pending = reconnect(config);
    await vi.advanceTimersByTimeAsync(RECONNECT_BUDGET_MS);
    const connections = await pending;

    expect(connections.map(c => c.connector.id)).toEqual(['other']);
    expect(localStorage.getItem(FLAG_KEY)).toBe('1');
  });

  it('never creates a wallet while restoring, and drops a flag whose user has none', async () => {
    const { runtime, ops, config } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish({ ...loggedIn(fakeWallet()), hasEmbeddedAccount: false, embedded: undefined });

    const connections = await reconnect(config);

    expect(ops.createWallet).not.toHaveBeenCalled();
    expect(connections.map(c => c.connector.id)).toEqual(['other']);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
  });

  it('never waits on Privy without a readable connected flag, and a failed read does not wedge later reconnects', async () => {
    const { runtime, privy, config } = setup();
    const waitFor = vi.spyOn(runtime, 'waitFor');
    expect((await reconnect(config)).map(c => c.connector.id)).toEqual(['other']);
    expect(waitFor).not.toHaveBeenCalled();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(await privy.isAuthorized()).toBe(false);
    await reconnect(config);
    expect((await reconnect(config)).map(c => c.connector.id)).toEqual(['other']);
  });

  it('does not overwrite a wallet the user picked while Privy was still restoring', async () => {
    const { runtime, config, other } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    const wallet = fakeWallet();
    runtime.publish({ ...loggedIn(wallet), embedded: undefined });

    const restoring = reconnect(config);
    await connect(config, { connector: other });
    runtime.publish(loggedIn(wallet));
    await restoring;

    expect(config.state.current).toBe(other.uid);
    expect([...config.state.connections.values()].map(c => c.connector.id)).not.toContain(PRIVY_CONNECTOR_ID);
    expect(localStorage.getItem(FLAG_KEY)).toBe('1');
  });

  it('keeps the live session when wagmi runs its reconnect again', async () => {
    const { runtime, config, privy } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    const wallet = fakeWallet();
    runtime.publish(loggedIn(wallet));
    await reconnect(config);

    await reconnect(config);

    expect(wallet.getEthereumProvider).toHaveBeenCalledOnce();
    expect(config.state.status).toBe('connected');
    expect(await request(privy, { method: 'eth_chainId' })).toBe(numberToHex(sonic.id));
  });
});

describe('privyConnector — interactive supersession', () => {
  it('keeps an open login alive when wagmi runs a background reconnect', async () => {
    const { runtime, ops, config, privy } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish(loggedOut);
    const loggingIn = connect(config, { connector: privy });
    await vi.waitFor(() => expect(ops.login).toHaveBeenCalled());

    await reconnect(config, { connectors: [privy] });
    runtime.publish(loggedIn(fakeWallet()));
    runtime.loginCompleted();

    await expect(loggingIn).resolves.toEqual({ accounts: [getAddress(ADDRESS)], chainId: sonic.id });
    expect(config.state.status).toBe('connected');
    expect(localStorage.getItem(FLAG_KEY)).toBe('1');
  });

  it('lets a user connect take over a restore that is still waiting', async () => {
    const { runtime, ops, config, privy } = setup();
    localStorage.setItem(FLAG_KEY, '1');
    const wallet = fakeWallet();
    runtime.publish({ ...loggedIn(wallet), embedded: undefined });

    const restoring = reconnect(config, { connectors: [privy] });
    const connecting = connect(config, { connector: privy });
    runtime.publish(loggedIn(wallet));

    await expect(connecting).resolves.toEqual({ accounts: [getAddress(ADDRESS)], chainId: sonic.id });
    await restoring;
    expect(ops.login).not.toHaveBeenCalled();
    expect(config.state.status).toBe('connected');
  });
});

describe('privyConnector — while connected', () => {
  it('disconnects and clears the flag when the Privy session ends elsewhere', async () => {
    const { runtime, config } = await connected();

    runtime.publish(loggedOut);

    expect(config.state.status).toBe('disconnected');
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
  });

  it('disconnects rather than follow a different address', async () => {
    const { runtime, config } = await connected();

    runtime.publish(loggedIn(fakeWallet(OTHER)));

    expect(config.state.status).toBe('disconnected');
  });

  it('re-attaches quietly when Privy replaces the wallet object for the same address', async () => {
    const { runtime, config, privy } = await connected();
    const replacement = fakeWallet();
    const change = vi.fn();
    privy.emitter.on('change', change);

    runtime.publish(loggedIn(replacement));
    await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());

    expect(config.state.status).toBe('connected');
    expect(change).not.toHaveBeenCalled();
  });

  it('ignores transient ticks while Privy reloads the user', async () => {
    const { runtime, config, wallet } = await connected();

    runtime.publish({ ...loggedIn(wallet), userLoaded: false, embedded: undefined });
    runtime.publish({ ...loggedIn(wallet), ready: false, hasEmbeddedAccount: false, embedded: undefined });
    runtime.publish({ ...loggedIn(wallet), embedded: undefined }); // linked, not listed yet

    expect(config.state.status).toBe('connected');
  });

  it('switches chain in-band and reports the verified chain', async () => {
    const { config, privy, wallet } = await connected();

    await switchChain(config, { chainId: base.id });

    expect(await privy.getChainId()).toBe(base.id);
    expect(config.state.chainId).toBe(base.id);
    expect(wallet.switchChain).toHaveBeenCalledWith(base.id);
    await expect(getConnectorClient(config)).resolves.toMatchObject({ chain: { id: base.id } });
  });

  it('keeps the old chain when the wallet does not actually switch', async () => {
    const context = setup();
    context.runtime.publish(loggedIn(fakeWallet(ADDRESS, { ignoreSwitch: true })));
    await connect(context.config, { connector: context.privy });

    await expect(context.privy.switchChain?.({ chainId: base.id })).rejects.toBeInstanceOf(SwitchChainError);
    expect(await context.privy.getChainId()).toBe(sonic.id);
  });

  it('routes wallet_switchEthereumChain from the wallet client through the validated switch', async () => {
    const { privy } = await connected();

    await request(privy, { method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(base.id) }] });

    expect(await privy.getChainId()).toBe(base.id);
    await expect(
      request(privy, { method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(mainnet.id) }] }),
    ).rejects.toBeInstanceOf(SwitchChainError);
    await expect(request(privy, { method: 'wallet_switchEthereumChain', params: [] })).rejects.toThrow(/Invalid/);
  });

  it('aligns a replacement wallet to a chain switch that finished while it was loading', async () => {
    const { runtime, config, privy } = await connected();
    const providerGate = Promise.withResolvers<void>();
    const replacement = fakeWallet(ADDRESS, { providerGate: providerGate.promise });

    runtime.publish(loggedIn(replacement));
    await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());
    await switchChain(config, { chainId: base.id });
    providerGate.resolve();
    await drain();

    expect(config.state.chainId).toBe(base.id);
    expect(Number(await request(privy, { method: 'eth_chainId' }))).toBe(base.id);
  });

  it('aligns a replacement wallet that finished loading while a chain switch was still running', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    context.runtime.publish(loggedIn(fakeWallet(ADDRESS, { switchGate: switchGate.promise })));
    await connect(context.config, { connector: context.privy });
    const providerGate = Promise.withResolvers<void>();
    const replacement = fakeWallet(ADDRESS, { providerGate: providerGate.promise });

    context.runtime.publish(loggedIn(replacement));
    await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());
    const switching = switchChain(context.config, { chainId: base.id });
    await drain();
    providerGate.resolve();
    await drain();
    switchGate.resolve();
    await switching;
    await drain();

    expect(context.config.state.chainId).toBe(base.id);
    expect(Number(await request(context.privy, { method: 'eth_chainId' }))).toBe(base.id);
  });

  it('ends the session at once when the logout arrives mid-switch, and the switch fails keeping no chain', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    await connect(context.config, { connector: context.privy });
    const change = vi.fn();
    context.privy.emitter.on('change', change);

    const switching = switchChain(context.config, { chainId: base.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());
    context.runtime.publish(loggedOut);
    expect(context.config.state.status).toBe('disconnected');
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    switchGate.resolve();
    await expect(switching).rejects.toThrow('The Privy session ended during the switch.');

    expect(change).not.toHaveBeenCalled();
    expect(await context.privy.getChainId()).toBe(sonic.id);
  });

  it('still waits for a switch to end before it takes a replacement wallet', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    await connect(context.config, { connector: context.privy });

    const switching = switchChain(context.config, { chainId: base.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());
    const replacement = fakeWallet(ADDRESS);
    context.runtime.publish(loggedIn(replacement));
    await drain();
    expect(replacement.getEthereumProvider).not.toHaveBeenCalled();
    switchGate.resolve();
    await switching;
    await drain();

    expect(replacement.getEthereumProvider).toHaveBeenCalled();
    expect(context.config.state.chainId).toBe(base.id);
    expect(Number(await request(context.privy, { method: 'eth_chainId' }))).toBe(base.id);
  });

  it("does not let a switch that outlived its session end the next session's switch early", async () => {
    const context = setup();
    const firstGate = Promise.withResolvers<void>();
    const first = fakeWallet(ADDRESS, { switchGate: firstGate.promise });
    context.runtime.publish(loggedIn(first));
    await connect(context.config, { connector: context.privy });
    const oldSwitch = switchChain(context.config, { chainId: base.id });
    await vi.waitFor(() => expect(first.switchChain).toHaveBeenCalled());
    context.runtime.publish(loggedOut);

    const secondGate = Promise.withResolvers<void>();
    const second = fakeWallet(ADDRESS, { switchGate: secondGate.promise });
    context.runtime.publish(loggedIn(second));
    await connect(context.config, { connector: context.privy });
    const newSwitch = switchChain(context.config, { chainId: base.id });
    await vi.waitFor(() => expect(second.switchChain).toHaveBeenCalled());
    firstGate.resolve();
    await expect(oldSwitch).rejects.toThrow('The Privy session ended during the switch.');
    const replacement = fakeWallet(ADDRESS);
    context.runtime.publish(loggedIn(replacement));
    await drain();
    expect(replacement.getEthereumProvider).not.toHaveBeenCalled();
    secondGate.resolve();
    await newSwitch;
    await drain();

    expect(context.config.state.chainId).toBe(base.id);
    expect(Number(await request(context.privy, { method: 'eth_chainId' }))).toBe(base.id);
  });

  it('never times out a pass-through signing request (MFA or confirmation modal)', async () => {
    vi.useFakeTimers();
    const context = setup();
    context.runtime.publish(loggedIn(fakeWallet(ADDRESS, { signDelayMs: INTERNAL_CALL_MS * 3 })));
    const connecting = connect(context.config, { connector: context.privy });
    await vi.runAllTimersAsync();
    await connecting;

    const signing = request(context.privy, { method: 'personal_sign' });
    await vi.advanceTimersByTimeAsync(INTERNAL_CALL_MS * 3);

    await expect(signing).resolves.toBe('0x5ig');
  });

  it('keeps one provider object across logout and a new login', async () => {
    const { runtime, config, privy } = await connected();
    const before = await privy.getProvider();

    runtime.publish(loggedOut);
    runtime.publish(loggedIn(fakeWallet(OTHER)));
    await connect(config, { connector: privy });

    expect(await privy.getProvider()).toBe(before);
  });

  it('disconnect signs out of Privy and aborts a pending login', async () => {
    const context = setup();
    context.runtime.publish(loggedOut);
    const pending = connect(context.config, { connector: context.privy });
    await vi.waitFor(() => expect(context.ops.login).toHaveBeenCalled());

    await context.privy.disconnect();

    await expect(pending).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(context.ops.logout).toHaveBeenCalledOnce();
  });

  it("with disconnectBehavior 'detach', keeps the Privy session so the next connect needs no code", async () => {
    const { runtime, ops, config, privy } = setup({ disconnectBehavior: 'detach' });
    runtime.publish(loggedIn(fakeWallet()));
    await connect(config, { connector: privy });

    await disconnect(config, { connector: privy });

    expect(ops.logout).not.toHaveBeenCalled();
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    await expect(connect(config, { connector: privy })).resolves.toEqual({
      accounts: [getAddress(ADDRESS)],
      chainId: sonic.id,
    });
    expect(ops.login).not.toHaveBeenCalled();
  });
});

describe('privyConnector — signing out', () => {
  const signOutGate = (runtime: ReturnType<typeof createPrivyRuntime>) => {
    const gate = Promise.withResolvers<void>();
    const logout = async () => {
      await gate.promise;
      runtime.publish(loggedOut);
    };
    return { gate, logout };
  };

  it('returns at once, so a wallet connected during the sign-out request stays connected', async () => {
    const { runtime, ops, config, privy, other } = await connected();
    const { gate, logout } = signOutGate(runtime);
    ops.logout.mockImplementation(logout);

    await disconnect(config, { connector: privy });
    await connect(config, { connector: other });
    gate.resolve();
    await vi.waitFor(() => expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull());

    expect(config.state.status).toBe('connected');
    expect(config.state.current).toBe(other.uid);
  });

  it('finishes a sign-out a reload or closed tab cut short before it trusts the Privy session', async () => {
    const { runtime, ops, config, privy } = setup();
    const wallet = fakeWallet();
    localStorage.setItem(SIGN_OUT_KEY, '1');
    runtime.publish(loggedIn(wallet));
    ops.logout.mockImplementation(async () => runtime.publish(loggedOut));
    ops.login.mockImplementation(() => queueMicrotask(() => runtime.publish(loggedIn(wallet))));

    await connect(config, { connector: privy });

    expect(ops.logout).toHaveBeenCalledOnce();
    expect(ops.login).toHaveBeenCalledOnce();
    expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull();
  });

  it('refuses to connect over a session it could not sign out of', async () => {
    const { runtime, ops, config, privy } = setup();
    localStorage.setItem(SIGN_OUT_KEY, '1');
    runtime.publish(loggedIn(fakeWallet()));
    ops.logout.mockRejectedValue(new Error('offline'));

    await expect(connect(config, { connector: privy })).rejects.toThrow('Could not sign out');
    expect(ops.login).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_OUT_KEY)).toBe('1');
  });

  it('refuses to reuse a session whose sign-out failed when storage refused the marker', async () => {
    const { ops, config, privy } = await connected();
    ops.logout.mockRejectedValue(new Error('offline'));
    refuseStorageWrites();

    await disconnect(config, { connector: privy });

    await expect(connect(config, { connector: privy })).rejects.toThrow('Could not sign out');
    expect(ops.login).not.toHaveBeenCalled();
  });

  it('waits for a sign-out still in flight even when storage refused the marker', async () => {
    const { runtime, ops, config, privy, wallet } = await connected();
    const { gate, logout } = signOutGate(runtime);
    ops.logout.mockImplementation(logout);
    ops.login.mockImplementation(() => queueMicrotask(() => runtime.publish(loggedIn(wallet))));
    refuseStorageWrites();

    await disconnect(config, { connector: privy });
    const reconnecting = connect(config, { connector: privy });
    await settle();
    expect(ops.login).not.toHaveBeenCalled();
    gate.resolve();

    await expect(reconnecting).resolves.toEqual({ accounts: [getAddress(ADDRESS)], chainId: sonic.id });
    expect(ops.login).toHaveBeenCalledOnce();
  });

  it('signs out when the SDK disconnects while the page-load restore is still waiting on Privy', async () => {
    const { runtime, ops, config, sdkDisconnect } = setup();
    const wallet = fakeWallet();
    localStorage.setItem(FLAG_KEY, '1');
    runtime.publish({ ...loggedIn(wallet), ready: false });
    ops.logout.mockImplementation(async () => runtime.publish(loggedOut));

    const restoring = reconnect(config);
    await settle();
    await sdkDisconnect();
    runtime.publish(loggedIn(wallet));
    const connections = await restoring;

    expect(connections.map(c => c.connector.id)).not.toContain(PRIVY_CONNECTOR_ID);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    await vi.waitFor(() => expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull());
    expect(ops.logout).toHaveBeenCalledOnce();
  });

  it('stands down for a wallet connected during the Privy login, signs out of it, and asks for a new code next time', async () => {
    const { runtime, ops, config, privy, other, sdkDisconnect } = setup();
    const wallet = fakeWallet();
    runtime.publish(loggedOut);
    ops.logout.mockImplementation(async () => runtime.publish(loggedOut));
    const loggingIn = connect(config, { connector: privy });
    await vi.waitFor(() => expect(ops.login).toHaveBeenCalled());

    await connect(config, { connector: other });
    runtime.publish(loggedIn(wallet));
    runtime.loginCompleted();
    await expect(loggingIn).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(config.state.current).toBe(other.uid);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    await sdkDisconnect();
    await disconnect(config, { connector: other });
    await vi.waitFor(() => expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull());
    expect(ops.logout).toHaveBeenCalledOnce();

    ops.login.mockImplementation(() => queueMicrotask(() => runtime.publish(loggedIn(wallet))));
    await expect(connect(config, { connector: privy })).resolves.toMatchObject({ accounts: [getAddress(ADDRESS)] });
    expect(ops.login).toHaveBeenCalledTimes(2);
  });

  it("with disconnectBehavior 'detach', keeps the session of a login whose connect failed", async () => {
    const { runtime, ops, config, privy, other } = setup({ disconnectBehavior: 'detach' });
    runtime.publish(loggedOut);
    const loggingIn = connect(config, { connector: privy });
    await vi.waitFor(() => expect(ops.login).toHaveBeenCalled());

    await connect(config, { connector: other });
    runtime.publish(loggedIn(fakeWallet()));
    runtime.loginCompleted();
    await expect(loggingIn).rejects.toBeInstanceOf(UserRejectedRequestError);
    await settle();

    expect(ops.logout).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull();
  });

  it('leaves Privy alone on an SDK disconnect when it was not in use', async () => {
    const { runtime, ops, sdkDisconnect } = setup();
    runtime.publish(loggedOut);

    await sdkDisconnect();
    await settle();

    expect(ops.logout).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_OUT_KEY)).toBeNull();
  });
});

describe('privyConnector — cancellation and teardown', () => {
  it('does not commit an attempt that was disconnected while the wallet provider was loading', async () => {
    const context = setup();
    const providerGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { providerGate: providerGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy });
    await vi.waitFor(() => expect(wallet.getEthereumProvider).toHaveBeenCalled());

    await context.privy.disconnect();
    providerGate.resolve();

    await expect(connecting).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(await context.privy.getAccounts()).toEqual([]);
  });

  it('does not commit an attempt that was disconnected while switching to the requested chain', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy, chainId: base.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());

    await context.privy.disconnect();
    switchGate.resolve();

    await expect(connecting).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(context.config.state.status).not.toBe('connected');
  });

  it('does not commit an attempt whose Privy session ended while the wallet provider was loading', async () => {
    const context = setup();
    const providerGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { providerGate: providerGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy });
    await vi.waitFor(() => expect(wallet.getEthereumProvider).toHaveBeenCalled());

    context.runtime.publish(loggedOut);
    providerGate.resolve();

    await expect(connecting).rejects.toThrow('The Privy session has ended.');
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(await context.privy.getAccounts()).toEqual([]);
  });

  it('does not commit an attempt whose Privy session ended while switching to the requested chain', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy, chainId: base.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());

    context.runtime.publish(loggedOut);
    switchGate.resolve();

    await expect(connecting).rejects.toThrow('The Privy session ended during the switch.');
    expect(localStorage.getItem(FLAG_KEY)).toBeNull();
    expect(context.config.state.status).not.toBe('connected');
  });

  it('does not commit an attempt whose Privy session ended and restarted while switching to the requested chain', async () => {
    const context = setup();
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy, chainId: base.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());

    context.runtime.publish(loggedOut);
    context.runtime.publish(loggedIn(wallet));
    switchGate.resolve();

    await expect(connecting).rejects.toThrow('The Privy session ended during the switch.');
    expect(context.config.state.status).not.toBe('connected');
    await expect(request(context.privy, { method: 'eth_chainId' })).rejects.toThrow(/not connected/);
  });

  it('reports no switched chain after a connect that failed past the switch', async () => {
    const context = setup();
    const providerGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { providerGate: providerGate.promise });
    context.runtime.publish(loggedIn(wallet));
    // Another wallet connects while Privy prepares; the attempt is refused only after it switched.
    const connecting = connect(context.config, { connector: context.privy, chainId: base.id });
    await vi.waitFor(() => expect(wallet.getEthereumProvider).toHaveBeenCalled());
    await connect(context.config, { connector: context.other });
    providerGate.resolve();

    await expect(connecting).rejects.toBeInstanceOf(UserRejectedRequestError);
    expect(wallet.switchChain).toHaveBeenCalled();
    expect(await context.privy.getChainId()).toBe(sonic.id);
  });

  it('leaves no watcher behind from a superseded attempt', async () => {
    const context = setup();
    const providerGate = Promise.withResolvers<void>();
    const first = fakeWallet(ADDRESS, { providerGate: providerGate.promise });
    context.runtime.publish(loggedIn(first));
    const firstAttempt = context.privy.connect();
    await vi.waitFor(() => expect(first.getEthereumProvider).toHaveBeenCalled());

    context.runtime.publish(loggedIn(fakeWallet()));
    const secondAttempt = context.privy.connect();
    await expect(firstAttempt).rejects.toBeInstanceOf(UserRejectedRequestError);
    await secondAttempt;
    providerGate.resolve();
    await settle();

    const disconnects = vi.fn();
    context.privy.emitter.on('disconnect', disconnects);
    await context.privy.disconnect();
    context.runtime.publish(loggedOut);

    expect(disconnects).not.toHaveBeenCalled();
  });

  it('never re-attaches a provider that arrives after disconnect', async () => {
    const { runtime, privy } = await connected();
    const providerGate = Promise.withResolvers<void>();
    const replacement = fakeWallet(ADDRESS, { providerGate: providerGate.promise });
    runtime.publish(loggedIn(replacement));
    await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());

    await privy.disconnect();
    providerGate.resolve();
    await settle();

    await expect(request(privy, { method: 'eth_chainId' })).rejects.toThrow(/not connected/);
  });
});

describe('privyConnector — provider session', () => {
  const TX_PARAMS = [{ from: ADDRESS, to: OTHER, value: '0x1' }];
  const answering = (hash: string) => ({
    respond: (method: string) => (method === 'eth_sendTransaction' ? hash : undefined),
  });

  it("sends requests to the connected wallet's provider", async () => {
    const context = setup();
    context.runtime.publish(loggedIn(fakeWallet(ADDRESS, answering('0x01'))));
    await connect(context.config, { connector: context.privy });

    expect(await request(context.privy, { method: 'eth_sendTransaction', params: TX_PARAMS })).toBe('0x01');
  });

  it("sends requests to a replacement wallet's provider once it is attached", async () => {
    const context = setup();
    context.runtime.publish(loggedIn(fakeWallet(ADDRESS, answering('0x01'))));
    await connect(context.config, { connector: context.privy });
    expect(await request(context.privy, { method: 'eth_sendTransaction', params: TX_PARAMS })).toBe('0x01');
    const replacement = fakeWallet(ADDRESS, answering('0x02'));

    context.runtime.publish(loggedIn(replacement));
    await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());
    await drain();

    expect(await request(context.privy, { method: 'eth_sendTransaction', params: TX_PARAMS })).toBe('0x02');
  });

  it("fails requests with 4900 after a disconnect with disconnectBehavior 'detach'", async () => {
    const { runtime, config, privy } = setup({ disconnectBehavior: 'detach' });
    runtime.publish(loggedIn(fakeWallet()));
    await connect(config, { connector: privy });

    await disconnect(config, { connector: privy });

    await expect(request(privy, { method: 'eth_chainId' })).rejects.toMatchObject({ code: 4900 });
  });

  it('without sponsorship, forwards a send without reading the chain first', async () => {
    const context = setup();
    const wallet = fakeWallet(ADDRESS, answering('0x01'));
    context.runtime.publish(loggedIn(wallet));
    await connect(context.config, { connector: context.privy });
    const walletProvider = await wallet.getEthereumProvider();
    const seen = vi.spyOn(walletProvider, 'request');

    await request(context.privy, { method: 'eth_sendTransaction', params: TX_PARAMS });

    expect(seen.mock.calls).toEqual([[{ method: 'eth_sendTransaction', params: TX_PARAMS }]]);
  });
});

describe('privyConnector — calls into Privy that never settle', () => {
  it('skips the modal for an authenticated user without a wallet and does not hang on a createWallet() that never settles', async () => {
    vi.useFakeTimers();
    const { runtime, ops, config, privy } = setup();
    const wallet = fakeWallet();
    ops.createWallet.mockImplementation(() => new Promise<undefined>(() => undefined));
    runtime.publish({ ...loggedIn(wallet), hasEmbeddedAccount: false, embedded: undefined });

    const connecting = connect(config, { connector: privy });
    await vi.advanceTimersByTimeAsync(WALLET_MS);
    runtime.publish(loggedIn(wallet));

    await expect(connecting).resolves.toEqual({ accounts: [getAddress(ADDRESS)], chainId: sonic.id });
    expect(ops.login).not.toHaveBeenCalled();
    expect(ops.createWallet).toHaveBeenCalledOnce();
  });
});

describe('gas sponsorship', () => {
  const SESSION = getAddress(ADDRESS);
  const TO = getAddress(OTHER);
  const PAYMASTER = getAddress('0x00000000000000000000000000000000000009a7');
  const WALLET_HASH = pad('0xfeed', { size: 32 });
  const EXECUTE_ABI = parseAbi(['function execute(address to, uint256 value, bytes data)']);
  const USER_OPERATION_EVENT = getAbiItem({ abi: entryPoint07Abi, name: 'UserOperationEvent' });

  type Provider = { request(args: RequestArgs): Promise<unknown> };

  /** A chain that mines each sponsored send as one v0.7 user operation, and the RPC reads for it. */
  function fakeChain() {
    const mined: { readonly log: { readonly transactionHash: Hash }; readonly input: Hex }[] = [];
    // How the next mined operation ends.
    const outcome: { success: boolean; paymaster: Address } = { success: true, paymaster: PAYMASTER };
    const reads = {
      getBlockNumber: vi.fn(async () => 100n),
      getTransactionReceipt: vi.fn(async (hash: Hash): Promise<unknown> => {
        const tx = mined.find(candidate => candidate.log.transactionHash === hash);
        return tx ? { blockNumber: '0x65', status: '0x1', logs: [tx.log] } : null;
      }),
      getTransaction: vi.fn(async (hash: Hash) => {
        const tx = mined.find(candidate => candidate.log.transactionHash === hash);
        return tx && { to: entryPoint07Address, input: tx.input };
      }),
    };
    function mine(tx: SponsoredTransaction): Hash {
      const nonce = BigInt(mined.length);
      const transactionHash = pad(toHex(mined.length + 1), { size: 32 });
      const log = {
        address: entryPoint07Address,
        topics: encodeEventTopics({
          abi: [USER_OPERATION_EVENT],
          eventName: 'UserOperationEvent',
          args: {
            userOpHash: pad(toHex(0x100 + mined.length), { size: 32 }),
            sender: SESSION,
            paymaster: outcome.paymaster,
          },
        }),
        data: encodeAbiParameters(
          [{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
          [nonce, outcome.success, 1n, 1n],
        ),
        blockNumber: '0x65',
        transactionHash,
        logIndex: '0x0',
        removed: false,
      };
      const callData = encodeFunctionData({
        abi: EXECUTE_ABI,
        functionName: 'execute',
        args: [tx.to, tx.value, tx.data ?? '0x'],
      });
      const op = {
        sender: SESSION,
        nonce,
        initCode: '0x',
        callData,
        accountGasLimits: zeroHash,
        preVerificationGas: 0n,
        gasFees: zeroHash,
        paymasterAndData: '0x',
        signature: '0x',
      } as const;
      const input = encodeFunctionData({ abi: entryPoint07Abi, functionName: 'handleOps', args: [[op], PAYMASTER] });
      mined.push({ log, input });
      return transactionHash;
    }
    return { reads, readsFor: vi.fn((_chainId: number) => reads), mine, mined, outcome };
  }

  /** Connected on `chainId`, sponsoring Base only. The wallet answers both send methods itself. */
  async function sponsored({
    chainId = base.id,
    respond,
    switchGate,
    disconnectBehavior,
  }: Pick<WalletOptions, 'chainId' | 'respond' | 'switchGate'> & { disconnectBehavior?: 'logout' | 'detach' } = {}) {
    const chain = fakeChain();
    const context = setup({
      disconnectBehavior,
      sponsorship: { chainIds: new Set([base.id]), reads: chain.readsFor },
    });
    // Privy resolves a sponsored send with the hash of the transaction that mined it.
    const send = vi.fn(async (tx: SponsoredTransaction): Promise<string> => chain.mine(tx));
    context.runtime.attach({ ...context.ops, sendSponsoredTransaction: send });
    const wallet = fakeWallet(ADDRESS, {
      chainId,
      switchGate,
      respond:
        respond ??
        (method => (method === 'eth_sendTransaction' || method === 'wallet_sendTransaction' ? WALLET_HASH : undefined)),
    });
    context.runtime.publish(loggedIn(wallet));
    await connect(context.config, { connector: context.privy });
    const walletRequests = vi.spyOn(await wallet.getEthereumProvider(), 'request');
    // test double: the Connector type erases the provider; ours is the DeferredProvider
    const provider = (await context.privy.getProvider()) as Provider;
    const requests = vi.spyOn(provider, 'request');
    const client = <C extends Chain | undefined>(clientChain: C) =>
      createWalletClient({ account: SESSION, chain: clientChain, transport: custom(provider) });
    const walletMethods = () => walletRequests.mock.calls.map(([args]) => args.method);
    const methods = () => requests.mock.calls.map(([args]) => args.method);
    return { ...context, chain, send, wallet, walletRequests, walletMethods, methods, client };
  }

  function causes(error: unknown): unknown[] {
    const chain: unknown[] = [];
    let at = error;
    while (at instanceof Error) {
      chain.push(at);
      at = at.cause;
    }
    return chain;
  }

  it('sponsors a viem send on a sponsored chain and returns the hash found on chain', async () => {
    const { chain, send, client, walletMethods } = await sponsored();

    const hash = await client(base).sendTransaction({ to: TO, value: 0n });

    expect(hash).toBe(chain.mined[0]?.log.transactionHash);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ from: SESSION, value: 0n, chainId: base.id }));
    expect(walletMethods()).not.toContain('eth_sendTransaction');
    expect(chain.readsFor).toHaveBeenCalledWith(base.id);
    const [blockRead] = chain.reads.getBlockNumber.mock.invocationCallOrder;
    const [sent] = send.mock.invocationCallOrder;
    expect(blockRead).toBeLessThan(sent ?? 0);
  });

  it('forwards a send on a chain that is not sponsored, pinned to it, without reading the chain', async () => {
    const { chain, send, client, walletRequests } = await sponsored({ chainId: sonic.id });

    expect(await client(sonic).sendTransaction({ to: TO, value: 0n })).toBe(WALLET_HASH);

    expect(walletRequests).toHaveBeenCalledWith({
      method: 'eth_sendTransaction',
      params: [{ from: SESSION, to: TO, value: '0x0', chainId: numberToHex(sonic.id) }],
    });
    expect(send).not.toHaveBeenCalled();
    expect(chain.readsFor).not.toHaveBeenCalled();
  });

  it("sponsors another wallet client's send too, as it would an app's own transaction", async () => {
    const { chain, send, client } = await sponsored();
    await client(base).sendTransaction({ to: TO, value: 0n });

    const hash = await client(base).sendTransaction({ to: TO, value: 1n });

    expect(hash).toBe(chain.mined[1]?.log.transactionHash);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('reports an unknown outcome when the sponsored send fails, and sends nothing else', async () => {
    const { send, client, walletMethods } = await sponsored();
    send.mockRejectedValueOnce(new Error('network down'));

    const error = await client(base)
      .sendTransaction({ to: TO, value: 0n })
      .catch((caught: unknown) => caught);

    expect(causes(error).some(cause => cause instanceof IndeterminateOutcomeError)).toBe(true);
    expect(walletMethods()).not.toContain('eth_sendTransaction');
    expect(walletMethods()).not.toContain('wallet_sendTransaction');
    expect(send).toHaveBeenCalledOnce();
  });

  it('does not let viem retry through wallet_sendTransaction when the send fails with InvalidParamsRpcError', async () => {
    const { send, client, methods, walletMethods } = await sponsored();
    send.mockRejectedValueOnce(new InvalidParamsRpcError(new Error('bad params')));

    const error = await client(base)
      .sendTransaction({ to: TO, value: 0n })
      .catch((caught: unknown) => caught);

    expect(causes(error).some(cause => cause instanceof IndeterminateOutcomeError)).toBe(true);
    expect(methods()).not.toContain('wallet_sendTransaction');
    expect(walletMethods()).not.toContain('wallet_sendTransaction');
    expect(send).toHaveBeenCalledOnce();
  });

  it('sponsors a direct wallet_sendTransaction request', async () => {
    const { chain, send, privy } = await sponsored();

    const hash = await request(privy, { method: 'wallet_sendTransaction', params: [{ from: SESSION, to: TO }] });

    expect(hash).toBe(chain.mined[0]?.log.transactionHash);
    expect(send).toHaveBeenCalledOnce();
  });

  it('sponsors a send viem routes to wallet_sendTransaction from its cached namespace', async () => {
    const { chain, send, config, client, methods, walletRequests, walletMethods } = await sponsored({
      chainId: sonic.id,
      respond: method => {
        if (method === 'eth_sendTransaction') throw new InvalidParamsRpcError(new Error('use the wallet namespace'));
        return method === 'wallet_sendTransaction' ? WALLET_HASH : undefined;
      },
    });
    const walletClient = client(undefined);
    expect(await walletClient.sendTransaction({ to: TO, value: 0n, chain: null })).toBe(WALLET_HASH);
    expect(walletMethods()).toEqual(expect.arrayContaining(['eth_sendTransaction', 'wallet_sendTransaction']));

    await switchChain(config, { chainId: base.id });
    walletRequests.mockClear();
    const sent = methods().length;
    const hash = await walletClient.sendTransaction({ to: TO, value: 0n, chain: null });

    expect(methods().slice(sent)).toEqual(['wallet_sendTransaction']);
    expect(hash).toBe(chain.mined[0]?.log.transactionHash);
    expect(send).toHaveBeenCalledOnce();
    expect(walletMethods()).not.toContain('wallet_sendTransaction');
    expect(walletMethods()).not.toContain('eth_sendTransaction');
  });

  it('answers no capabilities for a sponsored chain and passes the wallet answer through for others', async () => {
    const sonicCapabilities = { atomic: { status: 'supported' } };
    const { client, walletMethods } = await sponsored({
      respond: method =>
        method === 'wallet_getCapabilities' ? { [numberToHex(sonic.id)]: sonicCapabilities } : undefined,
    });

    expect(await client(base).getCapabilities({ chainId: base.id })).toBeUndefined();
    expect(walletMethods()).not.toContain('wallet_getCapabilities');
    expect(await client(base).getCapabilities({ chainId: sonic.id })).toEqual(sonicCapabilities);
  });

  it('rejects a batch on a sponsored chain without forwarding it', async () => {
    const { send, client, walletMethods } = await sponsored();

    const error = await client(base)
      .sendCalls({ calls: [{ to: TO, value: 0n }] })
      .catch((caught: unknown) => caught);

    const refusal = causes(error).find(cause => cause instanceof PrivySponsoredTransactionError);
    expect(refusal).toBeInstanceOf(PrivySponsoredTransactionError);
    expect(walletMethods()).not.toContain('wallet_sendCalls');
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects a batch for another chain than the wallet's without forwarding it", async () => {
    const { client, walletMethods } = await sponsored({ chainId: sonic.id });

    const error = await client(base)
      .sendCalls({ calls: [{ to: TO, value: 0n }] })
      .catch((caught: unknown) => caught);

    const refusal = causes(error).find(cause => cause instanceof PrivySponsoredTransactionError);
    expect(refusal).toMatchObject({
      message: `[wallet-sdk-react/privy] The batch is for chain ${base.id}, but the wallet is on chain ${sonic.id}.`,
    });
    expect(walletMethods()).not.toContain('wallet_sendCalls');
  });

  it("rejects a send for another chain than the wallet's without forwarding it", async () => {
    const { send, privy, walletMethods } = await sponsored({ chainId: sonic.id });

    await expect(
      request(privy, {
        method: 'eth_sendTransaction',
        params: [{ from: SESSION, to: TO, chainId: numberToHex(base.id) }],
      }),
    ).rejects.toThrow(`The transaction is for chain ${base.id}, but the wallet is on chain ${sonic.id}.`);
    expect(walletMethods()).not.toContain('eth_sendTransaction');
    expect(send).not.toHaveBeenCalled();
  });

  // An app's own client.request() keeps viem's default retries; a sponsored error must not be retried.
  it.each([
    ['an unknown outcome', 1, IndeterminateOutcomeError, new Error('Privy request failed'), {}, TO],
    ['a refusal before sending', 0, PrivySponsoredTransactionError, undefined, {}, '0x1234'],
    ['a failed operation', 1, PrivySponsoredTransactionError, undefined, { success: false }, TO],
  ] as const)('sends once on a direct request that ends in %s', async (_label, sends, sdkError, privyError, onChain, to) => {
    const { chain, send, client } = await sponsored();
    if (privyError) send.mockRejectedValueOnce(privyError);
    Object.assign(chain.outcome, onChain);

    const error = await client(base)
      .request({ method: 'eth_sendTransaction', params: [{ from: SESSION, to }] })
      .catch((caught: unknown) => caught);

    expect(send).toHaveBeenCalledTimes(sends);
    expect(error).toBeInstanceOf(TransactionRejectedRpcError);
    expect(causes(error).some(cause => cause instanceof sdkError)).toBe(true);
  });

  it('sends nothing when wagmi disconnects while the chain head is read, Privy staying logged in', async () => {
    const { chain, send, config, privy, runtime } = await sponsored({ disconnectBehavior: 'detach' });
    const head = Promise.withResolvers<bigint>();
    chain.reads.getBlockNumber.mockReturnValueOnce(head.promise);

    const pending = request(privy, { method: 'eth_sendTransaction', params: [{ from: SESSION, to: TO }] }).catch(
      (caught: unknown) => caught,
    );
    await vi.waitFor(() => expect(chain.reads.getBlockNumber).toHaveBeenCalled());
    await disconnect(config);
    expect(runtime.getSnapshot().authenticated).toBe(true);
    head.resolve(100n);

    const error = await pending;
    expect(error).toBeInstanceOf(ProviderDisconnectedError);
    expect(error).toMatchObject({ code: 4900 });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing for a request held across a logout mid-switch and a new login with the same wallet', async () => {
    const switchGate = Promise.withResolvers<void>();
    const { chain, send, config, privy, runtime, wallet } = await sponsored({ switchGate: switchGate.promise });
    const head = Promise.withResolvers<bigint>();
    chain.reads.getBlockNumber.mockReturnValueOnce(head.promise);

    const pending = request(privy, { method: 'eth_sendTransaction', params: [{ from: SESSION, to: TO }] }).catch(
      (caught: unknown) => caught,
    );
    await vi.waitFor(() => expect(chain.reads.getBlockNumber).toHaveBeenCalled());
    const switching = switchChain(config, { chainId: sonic.id });
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());
    runtime.publish(loggedOut);
    runtime.publish(loggedIn(wallet));
    await connect(config, { connector: privy });
    switchGate.resolve();
    await expect(switching).rejects.toThrow('The Privy session ended during the switch.');
    head.resolve(100n);

    const error = await pending;
    expect(error).toBeInstanceOf(ProviderDisconnectedError);
    expect(error).toMatchObject({ code: 4900 });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing for a request made during the first connect switch when the user logs out and in again', async () => {
    const chain = fakeChain();
    const context = setup({ sponsorship: { chainIds: new Set([base.id]), reads: chain.readsFor } });
    const send = vi.fn(async (tx: SponsoredTransaction): Promise<string> => chain.mine(tx));
    context.runtime.attach({ ...context.ops, sendSponsoredTransaction: send });
    const switchGate = Promise.withResolvers<void>();
    const wallet = fakeWallet(ADDRESS, { switchGate: switchGate.promise });
    context.runtime.publish(loggedIn(wallet));
    const connecting = connect(context.config, { connector: context.privy, chainId: base.id }).catch(
      (caught: unknown) => caught,
    );
    await vi.waitFor(() => expect(wallet.switchChain).toHaveBeenCalled());
    const head = Promise.withResolvers<bigint>();
    chain.reads.getBlockNumber.mockReturnValueOnce(head.promise);

    const pending = request(context.privy, {
      method: 'eth_sendTransaction',
      params: [{ from: SESSION, to: TO }],
    }).catch((caught: unknown) => caught);
    await vi.waitFor(() => expect(chain.reads.getBlockNumber).toHaveBeenCalled());
    context.runtime.publish(loggedOut);
    context.runtime.publish(loggedIn(wallet));
    switchGate.resolve();
    head.resolve(100n);

    expect(await pending).toBeInstanceOf(ProviderDisconnectedError);
    expect(await connecting).toBeInstanceOf(SwitchChainError);
    expect(send).not.toHaveBeenCalled();
  });

  describe('one sponsored send at a time', () => {
    const BUSY =
      'Another sponsored transaction from this wallet on this chain is still pending, so this one was not sent.';
    const sendArgs = { method: 'eth_sendTransaction', params: [{ from: SESSION, to: TO }] };

    /** Connected, with a first sponsored send handed to Privy and not settled. */
    async function firstPending(options: { disconnectBehavior?: 'logout' | 'detach' } = {}) {
      const context = await sponsored(options);
      const first = Promise.withResolvers<string>();
      context.send.mockReturnValueOnce(first.promise);
      const pending = request(context.privy, sendArgs).catch((caught: unknown) => caught);
      await vi.waitFor(() => expect(context.send).toHaveBeenCalledOnce());
      // Ends the first send as an unknown outcome, which needs no polling.
      const end = async () => {
        first.reject(new Error('network down'));
        expect(await pending).toBeInstanceOf(IndeterminateOutcomeError);
      };
      return { ...context, end };
    }

    it('refuses a second send across a wallet replacement for the same address', async () => {
      const { runtime, privy, send, end } = await firstPending();
      const replacement = fakeWallet(ADDRESS, { chainId: base.id });
      runtime.publish(loggedIn(replacement));
      await vi.waitFor(() => expect(replacement.getEthereumProvider).toHaveBeenCalled());
      await drain();

      await expect(request(privy, sendArgs)).rejects.toThrow(BUSY);
      expect(send).toHaveBeenCalledOnce();
      await end();
    });

    it('refuses a second send after wagmi runs its reconnect while attached', async () => {
      const { config, privy, send, end } = await firstPending();
      await reconnect(config);

      await expect(request(privy, sendArgs)).rejects.toThrow(BUSY);
      expect(send).toHaveBeenCalledOnce();
      await end();
    });

    it('does not block a send after a disconnect and a new connect', async () => {
      const { config, privy, send, chain, end } = await firstPending({ disconnectBehavior: 'detach' });
      await disconnect(config);
      await connect(config, { connector: privy });

      expect(await request(privy, sendArgs)).toBe(chain.mined[0]?.log.transactionHash);
      expect(send).toHaveBeenCalledTimes(2);
      await end();
    });
  });

  it("reads only Privy's hash when another op of the wallet was mined just before", async () => {
    const { chain, client } = await sponsored();
    const approve = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [TO, 1n] });
    const deposit = encodeFunctionData({ abi: parseAbi(['function deposit()']), functionName: 'deposit' });
    // Sent from another tab, in the same blocks.
    chain.mine({ from: SESSION, to: TO, data: approve, value: 0n, chainId: base.id });

    const depositHash = await client(base).sendTransaction({ to: TO, data: deposit });

    expect(depositHash).toBe(chain.mined[1]?.log.transactionHash);
    expect(chain.reads.getTransactionReceipt.mock.calls).toEqual([[depositHash]]);
  });
});
