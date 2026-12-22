// @vitest-environment happy-dom
import * as web3 from '@solana/web3.js';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { getWallets } from '@wallet-standard/app';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeBase58 } from '../src/core/bytes.js';
import { createConnection, createTransaction, PublicKey } from '../src/index.js';
import { type SolanaWalletState, useSolanaWallet } from '../src/react.js';
import { createMockWallet } from './mock-wallet.js';

const unregister: (() => void)[] = [];
const register = (mock: ReturnType<typeof createMockWallet>) => {
  let off = () => {};
  act(() => {
    off = getWallets().register(mock.wallet);
  });
  unregister.push(off);
  return mock;
};

/** Mounts the hook and returns a reader of its latest value. */
function mount(autoConnect = true) {
  let latest: SolanaWalletState | undefined;
  const Probe = () => {
    latest = useSolanaWallet({ autoConnect });
    return null;
  };
  const view = render(<Probe />);
  const state = (): SolanaWalletState => {
    if (!latest) throw new Error('The hook has not rendered');
    return latest;
  };
  return { state, unmount: view.unmount };
}

/** Selects by the name of a listed wallet, which the adapter package types as a branded string. */
const select = (state: () => SolanaWalletState, name: string) => {
  const listed = state().wallets.find(({ adapter }) => adapter.name === name);
  state().select(listed?.adapter.name ?? null);
};

const isConnectedTo = (state: () => SolanaWalletState, address: string) =>
  waitFor(() => expect(state().publicKey?.toBase58()).toBe(address));

async function mountConnected(options?: Parameters<typeof createMockWallet>[0]) {
  const mock = register(createMockWallet(options));
  const { state, unmount } = mount();
  act(() => select(state, mock.wallet.name));
  await isConnectedTo(state, mock.address);
  return { mock, state, unmount };
}

const recentBlockhash = new PublicKey(new Uint8Array(32).fill(3)).toBase58();
const payTo = new PublicKey(new Uint8Array(32).fill(4));

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  localStorage.clear();
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  for (const off of unregister.splice(0)) off();
  vi.restoreAllMocks();
});

describe('wallet list', () => {
  it('lists Solana wallets registered before and after mounting, and drops unregistered ones', () => {
    register(createMockWallet({ name: 'Early' }));
    const { state } = mount();
    register(createMockWallet({ name: 'Late' }));
    register(createMockWallet({ name: 'Not Solana', features: ['solana:signMessage'] }));
    expect(state().wallets.map(({ adapter, readyState }) => [adapter.name, readyState])).toEqual([
      ['Early', 'Installed'],
      ['Late', 'Installed'],
    ]);

    act(() => unregister.shift()?.());
    expect(state().wallets.map(({ adapter }) => adapter.name)).toEqual(['Late']);
  });

  it('stops listening to wallets when it unmounts', () => {
    const mock = register(createMockWallet());
    const { unmount } = mount();
    expect(mock.listenerCount()).toBe(1);
    unmount();
    expect(mock.listenerCount()).toBe(0);
  });
});

describe('connecting', () => {
  it('connects the selected wallet with a prompt and remembers it', async () => {
    const { mock, state } = await mountConnected();
    expect(mock.calls.connect).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(state()).toMatchObject({ connected: true, connecting: false, wallet: { adapter: { name: 'Mock' } } });
    expect(localStorage.getItem('walletName')).toBe('"Mock"');
  });

  it('connects on request when autoConnect is off', async () => {
    const mock = register(createMockWallet());
    const { state } = mount(false);
    act(() => select(state, 'Mock'));
    expect(mock.calls.connect).not.toHaveBeenCalled();
    await act(() => state().connect());
    expect(state().publicKey?.toBase58()).toBe(mock.address);
  });

  it('connects right after selecting, before the selection has rendered', async () => {
    const mock = register(createMockWallet());
    const { state } = mount(false);
    await act(async () => {
      const { connect } = state();
      select(state, 'Mock');
      await connect();
    });
    expect(state().publicKey?.toBase58()).toBe(mock.address);
  });

  it('reconnects a remembered wallet without prompting', async () => {
    localStorage.setItem('walletName', '"Mock"');
    const mock = register(createMockWallet({ trusted: true }));
    const { state } = mount();
    await isConnectedTo(state, mock.address);
    expect(mock.calls.connect).toHaveBeenCalledExactlyOnceWith({ silent: true });
  });

  it('forgets a remembered wallet that declines to reconnect', async () => {
    localStorage.setItem('walletName', '"Mock"');
    register(createMockWallet());
    const { state } = mount();
    await waitFor(() => expect(state().wallet).toBeNull());
    expect(localStorage.getItem('walletName')).toBeNull();
    expect(state().connecting).toBe(false);
  });

  it('deselects the wallet and rejects when the user declines', async () => {
    const mock = register(createMockWallet());
    mock.calls.connect.mockRejectedValue({ code: 4001, message: 'User rejected the request.' });
    const { state } = mount(false);
    act(() => select(state, 'Mock'));
    await act(() =>
      expect(state().connect()).rejects.toMatchObject({
        name: 'WalletConnectionError',
        message: 'User rejected the request.',
      }),
    );
    expect(state().wallet).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
  });

  it('disconnects the previous wallet when another is selected', async () => {
    const { mock, state } = await mountConnected();
    const second = register(createMockWallet({ name: 'Second', seed: 2 }));
    act(() => select(state, 'Second'));
    await isConnectedTo(state, second.address);
    expect(mock.calls.disconnect).toHaveBeenCalledOnce();
    expect(localStorage.getItem('walletName')).toBe('"Second"');
  });

  it('connects another wallet while the first still waits for approval, and keeps it when the first is declined', async () => {
    const first = register(createMockWallet({ name: 'First' }));
    const second = register(createMockWallet({ name: 'Second', seed: 2 }));
    let decline = (_reason: Error) => {};
    first.calls.connect.mockReturnValue(
      new Promise((_resolve, reject) => {
        decline = reject;
      }),
    );
    const { state } = mount();
    act(() => select(state, 'First'));
    await waitFor(() => expect(state().connecting).toBe(true));

    act(() => select(state, 'Second'));
    await isConnectedTo(state, second.address);
    expect(state().connecting).toBe(false);

    await act(async () => decline(new Error('declined')));
    expect(state().publicKey?.toBase58()).toBe(second.address);
    expect(second.calls.disconnect).not.toHaveBeenCalled();
    expect(localStorage.getItem('walletName')).toBe('"Second"');
  });

  it('stops showing a pending connection once the wallet is deselected', async () => {
    const mock = register(createMockWallet());
    mock.calls.connect.mockReturnValue(new Promise(() => {}));
    const { state } = mount();
    act(() => select(state, 'Mock'));
    await waitFor(() => expect(state().connecting).toBe(true));
    act(() => state().select(null));
    expect(state()).toMatchObject({ connecting: false, wallet: null });
  });

  it('disconnects and forgets the wallet', async () => {
    const { mock, state } = await mountConnected();
    await act(() => state().disconnect());
    expect(mock.calls.disconnect).toHaveBeenCalledOnce();
    expect(state()).toMatchObject({ connected: false, publicKey: null, wallet: null, disconnecting: false });
    expect(state().signTransaction).toBeUndefined();
    expect(localStorage.getItem('walletName')).toBeNull();
  });

  it('follows account changes, and disconnects when the wallet locks', async () => {
    const { mock, state } = await mountConnected();
    act(() => mock.switchAccount(5));
    expect(state().publicKey?.toBase58()).toBe(mock.addressOf(5));
    act(() => mock.lock());
    expect(state()).toMatchObject({ connected: false, wallet: null });
    expect(logged.mock.lastCall?.[0]).toMatchObject({ name: 'WalletDisconnectedError' });
  });

  it('keeps the selection when a wallet disconnects because the page unloads', async () => {
    const { mock } = await mountConnected();
    window.dispatchEvent(new Event('beforeunload'));
    act(() => mock.lock());
    expect(localStorage.getItem('walletName')).toBe('"Mock"');
  });
});

describe('signing', () => {
  it('signs our transactions and returns the same kind', async () => {
    const { mock, state } = await mountConnected();
    const transaction = createTransaction({ payerKey: new PublicKey(mock.address), recentBlockhash, instructions: [] });
    const signed = await state().signTransaction?.(transaction);
    expect(signed).toBeInstanceOf(transaction.constructor);
    expect(signed?.signatures[0]?.some(byte => byte !== 0)).toBe(true);
    const all = await state().signAllTransactions?.([transaction, transaction]);
    expect(all?.map(({ signatures }) => signatures)).toEqual([signed?.signatures, signed?.signatures]);
  });

  it("signs the app's own web3.js transactions, versioned and legacy", async () => {
    const signLegacy = (bytes: Uint8Array, secretKey: Uint8Array) => {
      const transaction = web3.Transaction.from(bytes);
      transaction.partialSign(web3.Keypair.fromSecretKey(secretKey));
      return transaction.serialize();
    };
    const { mock, state } = await mountConnected({ signLegacy });
    const payer = new web3.PublicKey(mock.address);
    const legacy = new web3.Transaction({ feePayer: payer, blockhash: recentBlockhash, lastValidBlockHeight: 1 });
    legacy.add(web3.SystemProgram.transfer({ fromPubkey: payer, toPubkey: payTo, lamports: 1 }));
    const signed = await state().signTransaction?.(legacy);
    expect(signed).toBeInstanceOf(web3.Transaction);
    expect(signed?.verifySignatures()).toBe(true);
  });

  it('signs messages, and reports a refusal', async () => {
    const { mock, state } = await mountConnected();
    expect(await state().signMessage?.(Uint8Array.of(1))).toEqual(new Uint8Array(64).fill(7));
    mock.calls.signMessage.mockRejectedValue(new Error('no'));
    await expect(state().signMessage?.(Uint8Array.of(1))).rejects.toMatchObject({
      name: 'WalletSignMessageError',
      message: 'no',
    });
  });

  it('leaves out what the wallet cannot do', async () => {
    const { state } = await mountConnected({ features: ['solana:signTransaction'] });
    expect(state()).toMatchObject({ signMessage: undefined, signIn: undefined });
  });

  it('connects through sign-in', async () => {
    const mock = register(createMockWallet({ features: ['solana:signTransaction', 'solana:signIn'] }));
    const { state } = mount(false);
    act(() => select(state, 'Mock'));
    await act(async () => void (await state().signIn?.({ statement: 'hi' })));
    expect(state().publicKey?.toBase58()).toBe(mock.address);
  });
});

describe('sendTransaction', () => {
  const connect = (endpoint = 'https://rpc.example') => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ jsonrpc: '2.0', id: '1', result: 'sent' }),
    );
    return { fetch, connection: createConnection(endpoint, { commitment: 'confirmed', fetch }) };
  };
  const build = (address: string) =>
    createTransaction({ payerKey: new PublicKey(address), recentBlockhash, instructions: [] });

  it('signs with the wallet and sends through the connection', async () => {
    const { mock, state } = await mountConnected();
    const { fetch, connection } = connect();
    expect(await state().sendTransaction(build(mock.address), connection, { maxRetries: 2 })).toBe('sent');
    const body: unknown = JSON.parse(String(fetch.mock.lastCall?.[1]?.body));
    expect(body).toMatchObject({
      method: 'sendTransaction',
      params: [expect.any(String), { encoding: 'base64', maxRetries: 2, preflightCommitment: 'confirmed' }],
    });
  });

  it('lets the wallet send when it can', async () => {
    const { mock, state } = await mountConnected({ features: ['solana:signAndSendTransaction'] });
    const signature = await state().sendTransaction(build(mock.address), connect().connection, { skipPreflight: true });
    expect(signature).toBe(encodeBase58(new Uint8Array(64).fill(9)));
    expect(mock.calls.signAndSendTransaction.mock.lastCall?.[0]).toMatchObject({
      chain: 'solana:mainnet',
      options: { preflightCommitment: 'confirmed', skipPreflight: true },
    });
  });

  it('refuses a cluster the account does not support', async () => {
    const { mock, state } = await mountConnected();
    const { connection } = connect('https://api.devnet.solana.com');
    await expect(state().sendTransaction(build(mock.address), connection)).rejects.toMatchObject({
      name: 'WalletSendTransactionError',
    });
  });

  it('requires a connected wallet', async () => {
    const { state } = mount(false);
    const { connection } = connect();
    await expect(state().sendTransaction(build(payTo.toBase58()), connection)).rejects.toMatchObject({
      name: 'WalletNotSelectedError',
    });
  });
});
