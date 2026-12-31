import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { UserRejectedRequestError } from 'viem';
import { PrivySponsoredTransactionError } from './errors.js';
import { PrivyBridge } from './PrivyBridge.js';
import { createPrivyRuntime } from './runtime.js';
import type { SponsoredTransaction } from './sponsorship/sponsoredSend.js';

type LoginCallbacks = { onComplete?: () => void; onError?: (code: string) => void };

const privy = vi.hoisted(() => ({
  state: {
    ready: true,
    authenticated: false,
    user: null as unknown,
    error: null as Error | null,
    logout: vi.fn(),
    isModalOpen: false,
  },
  wallets: { wallets: [] as unknown[], ready: true },
  login: vi.fn(),
  createWallet: vi.fn(),
  sendTransaction: vi.fn(async () => ({ hash: '' })),
  callbacks: [] as LoginCallbacks[],
}));

vi.mock('@privy-io/react-auth', () => ({
  usePrivy: () => privy.state,
  useWallets: () => privy.wallets,
  useCreateWallet: () => ({ createWallet: privy.createWallet }),
  useSendTransaction: () => ({ sendTransaction: privy.sendTransaction }),
  useLogin: (callbacks: LoginCallbacks) => {
    privy.callbacks.push(callbacks);
    return { login: privy.login };
  },
}));

const embeddedWallet = (address: string, walletIndex: number) => ({
  address,
  walletClientType: 'privy',
  walletIndex,
  getEthereumProvider: vi.fn(),
  switchChain: vi.fn(),
});

beforeEach(() => {
  privy.state = { ready: true, authenticated: false, user: null, error: null, logout: vi.fn(), isModalOpen: false };
  privy.wallets = { wallets: [], ready: true };
  privy.login.mockReset();
  privy.sendTransaction.mockClear();
  privy.callbacks = [];
});
afterEach(cleanup);

describe('PrivyBridge', () => {
  it('publishes Privy state, picking the first HD wallet whatever order Privy lists it in', () => {
    privy.state.authenticated = true;
    privy.state.isModalOpen = true;
    privy.state.user = { linkedAccounts: [{ type: 'wallet', walletClientType: 'privy', chainType: 'ethereum' }] };
    privy.wallets.wallets = [
      { address: '0x01', walletClientType: 'metamask' },
      embeddedWallet('0x03', 1),
      embeddedWallet('0x02', 0),
    ];
    const runtime = createPrivyRuntime();

    render(<PrivyBridge runtime={runtime} />);

    expect(runtime.getSnapshot()).toMatchObject({
      ready: true,
      authenticated: true,
      userLoaded: true,
      hasEmbeddedAccount: true,
      modalOpen: true,
    });
    expect(runtime.getSnapshot().embedded?.address).toBe('0x02');
  });

  it('publishes the embedded wallet as soon as Privy lists it, though useWallets().ready stays false', () => {
    // Privy's own flag also waits on external-wallet connectors, which the SDK's config turns off.
    privy.state.authenticated = true;
    privy.state.user = { linkedAccounts: [{ type: 'wallet', walletClientType: 'privy', chainType: 'ethereum' }] };
    privy.wallets = { wallets: [], ready: false };
    const runtime = createPrivyRuntime();
    const { rerender } = render(<PrivyBridge runtime={runtime} />);
    expect(runtime.getSnapshot().embedded).toBeUndefined();

    privy.wallets = { wallets: [embeddedWallet('0x02', 0)], ready: false };
    rerender(<PrivyBridge runtime={runtime} />);

    expect(runtime.getSnapshot()).toMatchObject({ hasEmbeddedAccount: true });
    expect(runtime.getSnapshot().embedded?.address).toBe('0x02');
  });

  it('opens the login modal and rejects only when the user closes it', async () => {
    const runtime = createPrivyRuntime();
    render(<PrivyBridge runtime={runtime} />);

    const loggingIn = runtime.login();
    expect(privy.login).toHaveBeenCalledOnce();
    privy.callbacks.at(-1)?.onError?.('invalid_credentials');
    privy.callbacks.at(-1)?.onError?.('exited_auth_flow');

    await expect(loggingIn).rejects.toBeInstanceOf(UserRejectedRequestError);
  });

  it('keeps the login callbacks object stable across renders', () => {
    const runtime = createPrivyRuntime();
    const { rerender } = render(<PrivyBridge runtime={runtime} />);
    rerender(<PrivyBridge runtime={runtime} />);

    expect(new Set(privy.callbacks).size).toBe(1);
  });

  it("survives StrictMode's simulated unmount: a restore waiting on Privy is not cut off", async () => {
    privy.state.ready = false;
    const runtime = createPrivyRuntime();
    const restoring = runtime.waitFor(s => s.ready, 1_000);

    const { rerender } = render(
      <StrictMode>
        <PrivyBridge runtime={runtime} />
      </StrictMode>,
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    privy.state = { ...privy.state, ready: true };
    rerender(
      <StrictMode>
        <PrivyBridge runtime={runtime} />
      </StrictMode>,
    );

    await expect(restoring).resolves.toMatchObject({ ready: true });
  });

  describe('sendSponsoredTransaction', () => {
    const TEE_TEXT =
      'Gas sponsorship needs a TEE wallet; nothing was sent. Turn on TEE execution in the Privy dashboard.';
    const UNAVAILABLE_TEXT =
      'The Privy wallet for this transaction is not available (logged out or switched); nothing was sent.';
    const from = '0x00000000000000000000000000000000000000Ab';
    const tx: SponsoredTransaction = {
      from,
      to: '0x0000000000000000000000000000000000000002',
      data: '0x1234',
      value: 5n,
      chainId: 146,
    };
    const teeAccount = {
      type: 'wallet',
      walletClientType: 'privy',
      chainType: 'ethereum',
      address: from,
      id: 'w1',
      recoveryMethod: 'privy-v2',
    };

    let rerender: ReturnType<typeof render>['rerender'];
    const mount = (user: unknown, showWalletUIs?: boolean) => {
      privy.state.user = user;
      const runtime = createPrivyRuntime();
      ({ rerender } = render(<PrivyBridge runtime={runtime} showWalletUIs={showWalletUIs} />));
      return runtime;
    };

    it('sends through Privy with sponsor on, for the wallet that signs, and returns the hash unchanged', async () => {
      const runtime = mount({ linkedAccounts: [teeAccount] });

      await expect(runtime.sendSponsoredTransaction(tx)).resolves.toBe('');

      expect(privy.sendTransaction).toHaveBeenCalledOnce();
      // The fake takes no parameters, so vitest types its calls as empty tuples.
      const [input, options] = privy.sendTransaction.mock.calls[0] as unknown as [unknown, object];
      expect(input).toStrictEqual({ from, to: tx.to, data: tx.data, value: tx.value, chainId: tx.chainId });
      expect(options).toStrictEqual({ sponsor: true, address: from });
      expect(options).not.toHaveProperty('uiOptions');
    });

    it('matches the linked account whatever the address case', async () => {
      const runtime = mount({ linkedAccounts: [{ ...teeAccount, address: from.toLowerCase() }] });

      await expect(runtime.sendSponsoredTransaction(tx)).resolves.toBe('');
      expect(privy.sendTransaction).toHaveBeenCalledOnce();
    });

    it('reads the user Privy holds now, not the one from the first render', async () => {
      const runtime = mount(null);
      privy.state = { ...privy.state, authenticated: true, user: { linkedAccounts: [teeAccount] } };
      rerender(<PrivyBridge runtime={runtime} />);

      await expect(runtime.sendSponsoredTransaction(tx)).resolves.toBe('');
      expect(privy.sendTransaction).toHaveBeenCalledWith(expect.anything(), { sponsor: true, address: from });
    });

    it.each([
      ['no code', new Error('Privy sponsored send failed')],
      ['a code that is not a documented refusal', Object.assign(new Error('x'), { code: 'unknown_error' })],
    ])("passes Privy's rejection with %s through as the same object", async (_case, failure) => {
      privy.sendTransaction.mockRejectedValueOnce(failure);
      const runtime = mount({ linkedAccounts: [teeAccount] });

      await expect(runtime.sendSponsoredTransaction(tx)).rejects.toBe(failure);
    });

    it.each([
      'transaction_broadcast_failure',
      'insufficient_funds',
      'policy_violation',
      'no_valid_user_session_keys',
      'user_session_keys_expired',
    ])("turns Privy's refusal %s into a nothing-sent error that names the code and keeps Privy's", async code => {
      const failure = Object.assign(new Error('Refused by Privy'), { code });
      privy.sendTransaction.mockRejectedValueOnce(failure);
      const runtime = mount({ linkedAccounts: [teeAccount] }, false);

      const error = await runtime.sendSponsoredTransaction(tx).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
      expect(error).toHaveProperty(
        'message',
        `[wallet-sdk-react/privy] Privy did not broadcast the transaction (${code}); nothing was sent.`,
      );
      expect(error).toHaveProperty('txHash', undefined);
      expect(error).toHaveProperty('cause', failure);
    });

    it.each([true, undefined])('does not call a refusal nothing-sent when showWalletUIs is %s', async showWalletUIs => {
      const failure = Object.assign(new Error('Refused by Privy'), { code: 'transaction_broadcast_failure' });
      privy.sendTransaction.mockRejectedValueOnce(failure);
      const runtime = mount({ linkedAccounts: [teeAccount] }, showWalletUIs);

      await expect(runtime.sendSponsoredTransaction(tx)).rejects.toBe(failure);
    });

    it.each([
      ['recoveryMethod is privy', { linkedAccounts: [{ ...teeAccount, recoveryMethod: 'privy' }] }, TEE_TEXT],
      [
        'recoveryMethod is user-passcode',
        { linkedAccounts: [{ ...teeAccount, recoveryMethod: 'user-passcode' }] },
        TEE_TEXT,
      ],
      ['the wallet has no id', { linkedAccounts: [{ ...teeAccount, id: undefined }] }, TEE_TEXT],
      [
        'no linked account is the sender',
        { linkedAccounts: [{ ...teeAccount, address: '0x0000000000000000000000000000000000000003' }] },
        UNAVAILABLE_TEXT,
      ],
      ['there is no user', null, UNAVAILABLE_TEXT],
    ])('refuses before Privy is called when %s', async (_case, user, text) => {
      const runtime = mount(user);

      const sending = runtime.sendSponsoredTransaction(tx);

      await expect(sending).rejects.toBeInstanceOf(PrivySponsoredTransactionError);
      await expect(sending).rejects.toHaveProperty('message', `[wallet-sdk-react/privy] ${text}`);
      expect(privy.sendTransaction).not.toHaveBeenCalled();
    });
  });
});
