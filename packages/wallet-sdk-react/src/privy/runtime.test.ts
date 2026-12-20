import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRejectedRequestError } from 'viem';
import { LOGIN_OPEN_MS } from './constants.js';
import { PrivyTimeoutError, PrivyUnavailableError } from './errors.js';
import { createPrivyRuntime, type PrivySnapshot } from './runtime.js';
import type { SponsoredTransaction } from './sponsorship/sponsoredSend.js';

const ready: PrivySnapshot = {
  ready: true,
  authenticated: false,
  error: null,
  userLoaded: false,
  hasEmbeddedAccount: false,
  embedded: undefined,
  modalOpen: false,
};

const ops = () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  createWallet: vi.fn(async () => undefined),
  sendSponsoredTransaction: vi.fn(async (_tx: SponsoredTransaction): Promise<string> => '0xhash'),
});
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('createPrivyRuntime', () => {
  it('ends pending waits and logins once the bridge stays unmounted', async () => {
    const runtime = createPrivyRuntime();
    runtime.attach(ops());
    const waiting = expect(runtime.waitFor(s => s.ready, 1_000)).rejects.toBeInstanceOf(PrivyUnavailableError);
    const loggingIn = expect(runtime.login()).rejects.toBeInstanceOf(PrivyUnavailableError);

    runtime.unmount();
    await settle();

    await waiting;
    await loggingIn;
    expect(runtime.getSnapshot().ready).toBe(false);
  });

  it('rejects current and later waits with the start-up failure', async () => {
    const runtime = createPrivyRuntime();
    const failure = new Error('Cannot initialize the Privy provider with an invalid Privy app ID');
    const waiting = runtime.waitFor(s => s.ready, 1_000);

    runtime.fail(failure);

    await expect(waiting).rejects.toBe(failure);
    await expect(runtime.waitFor(s => s.ready, 1_000)).rejects.toBe(failure);
  });

  it('rejects a wait with the reason it was aborted for', async () => {
    const runtime = createPrivyRuntime();
    const controller = new AbortController();
    const waiting = runtime.waitFor(s => s.ready, 1_000, controller.signal);
    const reason = new PrivyTimeoutError('Restoring the Privy session', 3_000);

    controller.abort(reason);

    await expect(waiting).rejects.toBe(reason);
  });

  describe('sendSponsoredTransaction', () => {
    const tx: SponsoredTransaction = {
      from: '0x0000000000000000000000000000000000000001',
      to: '0x0000000000000000000000000000000000000002',
      data: '0x',
      value: 0n,
      chainId: 1,
    };

    it('rejects with PrivyUnavailableError before the bridge attaches', async () => {
      const runtime = createPrivyRuntime();

      await expect(runtime.sendSponsoredTransaction(tx)).rejects.toBeInstanceOf(PrivyUnavailableError);
    });

    it("hands the transaction to the bridge's op and returns its result", async () => {
      const runtime = createPrivyRuntime();
      const privy = ops();
      runtime.attach(privy);

      await expect(runtime.sendSponsoredTransaction(tx)).resolves.toBe('0xhash');
      expect(privy.sendSponsoredTransaction).toHaveBeenCalledOnce();
      expect(privy.sendSponsoredTransaction.mock.calls[0]?.[0]).toBe(tx);
    });

    it('rejects with PrivyUnavailableError after the bridge unmounts', async () => {
      const runtime = createPrivyRuntime();
      runtime.attach(ops());
      runtime.unmount();

      await expect(runtime.sendSponsoredTransaction(tx)).rejects.toBeInstanceOf(PrivyUnavailableError);
    });
  });

  describe('login', () => {
    afterEach(() => vi.useRealTimers());

    it('fails when Privy never puts its login on screen (it only warns while it still holds a user)', async () => {
      vi.useFakeTimers();
      const runtime = createPrivyRuntime();
      runtime.attach(ops());
      runtime.publish(ready);

      const loggingIn = runtime.login();
      const outcome = expect(loggingIn).rejects.toThrow('Opening the Privy login');
      await vi.advanceTimersByTimeAsync(LOGIN_OPEN_MS);

      await outcome;
    });

    it('waits as long as the user needs once the login is on screen', async () => {
      vi.useFakeTimers();
      const runtime = createPrivyRuntime();
      const privy = ops();
      privy.login.mockImplementation(() => runtime.publish({ ...ready, modalOpen: true }));
      runtime.attach(privy);
      runtime.publish(ready);
      let settled = false;

      const loggingIn = runtime.login().finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(LOGIN_OPEN_MS * 20);
      expect(settled).toBe(false);
      runtime.loginCompleted();

      await expect(loggingIn).resolves.toBeUndefined();
    });

    it('rejects as a user rejection when the modal closes without a sign-in (e.g. terms declined)', async () => {
      const runtime = createPrivyRuntime();
      const privy = ops();
      privy.login.mockImplementation(() => runtime.publish({ ...ready, modalOpen: true }));
      runtime.attach(privy);
      runtime.publish(ready);

      const loggingIn = runtime.login();
      runtime.publish(ready);

      await expect(loggingIn).rejects.toBeInstanceOf(UserRejectedRequestError);
    });
  });
});
