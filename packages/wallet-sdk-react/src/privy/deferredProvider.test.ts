import { IndeterminateOutcomeError } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import {
  type Address,
  BaseError,
  createWalletClient,
  custom,
  getAddress,
  type Hash,
  InvalidParamsRpcError,
  ProviderDisconnectedError,
  TransactionRejectedRpcError,
  UserRejectedRequestError,
} from 'viem';
import { createDeferredProvider, type SessionView, type Sponsorship } from './deferredProvider.js';
import { PrivySponsoredTransactionError, PrivyTimeoutError } from './errors.js';
import { readSponsoredTransaction, type SponsoredTransaction, SponsoredSender } from './sponsorship/sponsoredSend.js';

const SPONSORED = 8453;
const UNSPONSORED = 146;
const ADDRESS: Address = getAddress('0x00000000000000000000000000000000000000aa');
const TO: Address = '0x00000000000000000000000000000000000000cc';
const HASH: Hash = `0x${'ab'.repeat(32)}`;
const NOT_SPONSORED_BATCH = 'Batched sends are not sponsored on this chain. Send each transaction on its own.';

type RequestArgs = { method: string; params?: unknown };

function fakeSession() {
  return {
    address: ADDRESS,
    provider: { request: vi.fn(async (_args: RequestArgs): Promise<unknown> => 'forwarded') },
    pendingChains: new Set<number>(),
  } satisfies SessionView;
}

function fakeSponsorship(chainIds: number[] = [SPONSORED]) {
  return {
    chainIds: new Set(chainIds),
    sender: { send: vi.fn(async (_tx: SponsoredTransaction, _guard?: () => void): Promise<Hash> => HASH) },
  } satisfies Sponsorship;
}

function setup({ sponsorship, chainId = SPONSORED }: { sponsorship?: Sponsorship; chainId?: number } = {}) {
  const first = fakeSession();
  let session: SessionView | undefined = first;
  const switchChain = vi.fn(async (_chainId: number): Promise<unknown> => undefined);
  const readChainId = vi.fn(async (): Promise<number> => chainId);
  const { provider } = createDeferredProvider({ switchChain, current: () => session, readChainId, sponsorship });
  return {
    provider,
    switchChain,
    readChainId,
    session: first,
    setSession: (next: SessionView | undefined) => {
      session = next;
    },
  };
}

const sendArgs = (params: unknown = [{ from: ADDRESS, to: TO, data: '0x1234', value: '0x1' }]) => ({
  method: 'eth_sendTransaction',
  params,
});

/**
 * Whether `error` or a link of its `cause` chain is an unknown outcome. The property is tested here, not a
 * consumer's retry rule: dapp-kit's guard has its own test.
 */
function holdsUnknownOutcome(error: unknown): boolean {
  let links = 0;
  for (let at = error; at instanceof Error && links < 1_000; at = at.cause, links++) {
    if (at instanceof IndeterminateOutcomeError) return true;
  }
  return false;
}

describe('createDeferredProvider', () => {
  it('fails with 4900 when no session is attached', async () => {
    const { provider, setSession } = setup();
    setSession(undefined);

    const error = await provider.request({ method: 'eth_chainId' }).catch(e => e);
    expect(error).toBeInstanceOf(ProviderDisconnectedError);
    expect(error).toMatchObject({ code: 4900 });
  });

  it.each([
    ['without sponsorship', undefined],
    ['with sponsorship', fakeSponsorship()],
  ])('routes wallet_switchEthereumChain to switchChain %s', async (_label, sponsorship) => {
    const { provider, switchChain, session } = setup({ sponsorship });

    await expect(
      provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] }),
    ).resolves.toBeNull();

    expect(switchChain).toHaveBeenCalledWith(SPONSORED);
    expect(session.provider.request).not.toHaveBeenCalled();
  });

  // An empty chain set never gets here: setup passes no sponsorship for it (setup.test.tsx).
  it('with no sponsorship, forwards a send unchanged and never reads the chain', async () => {
    const { provider, readChainId, session } = setup();
    const args = sendArgs();

    await expect(provider.request(args)).resolves.toBe('forwarded');

    expect(session.provider.request).toHaveBeenCalledExactlyOnceWith(args);
    expect(readChainId).not.toHaveBeenCalled();
  });

  it('sends a transaction on a sponsored chain through the sender', async () => {
    const sponsorship = fakeSponsorship();
    const { provider, session } = setup({ sponsorship });
    const args = sendArgs();

    await expect(provider.request(args)).resolves.toBe(HASH);

    const expected = readSponsoredTransaction(args.params, SPONSORED, ADDRESS);
    expect(expected).toMatchObject({ chainId: SPONSORED, from: ADDRESS });
    expect(sponsorship.sender.send).toHaveBeenCalledExactlyOnceWith(expected, expect.any(Function));
    expect(session.provider.request).not.toHaveBeenCalledWith(
      expect.objectContaining({ method: 'eth_sendTransaction' }),
    );
  });

  it.each([
    'eth_sendTransaction',
    'wallet_sendTransaction',
    'wallet_sendCalls',
  ])('forwards %s on a chain that is not sponsored, pinned to the chain read', async method => {
    const sponsorship = fakeSponsorship();
    const { provider, session } = setup({ sponsorship, chainId: UNSPONSORED });
    const request = { from: ADDRESS, to: TO, data: '0x1234', value: '0x1' };

    await expect(provider.request({ method, params: [request, 'extra'] })).resolves.toBe('forwarded');

    expect(session.provider.request).toHaveBeenCalledExactlyOnceWith({
      method,
      params: [{ ...request, chainId: '0x92' }, 'extra'],
    });
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it.each([
    ['a chainId', '0x92'],
    ['a numeric chainId', UNSPONSORED],
    ['a null chainId', null],
  ])('forwards a send that has %s as a new object on the chain read, leaving its params as they are', async (_label, chainId) => {
    const { provider, session } = setup({ sponsorship: fakeSponsorship(), chainId: UNSPONSORED });
    const args = sendArgs([{ from: ADDRESS, to: TO, chainId }]);

    await provider.request(args);

    const forwarded = session.provider.request.mock.calls[0]?.[0];
    expect(forwarded).toStrictEqual({
      method: 'eth_sendTransaction',
      params: [{ from: ADDRESS, to: TO, chainId: '0x92' }],
    });
    expect(forwarded).not.toBe(args);
    expect(args.params).toStrictEqual([{ from: ADDRESS, to: TO, chainId }]);
  });

  it("forwards a batch with the caller's own calls, pinning the chain on a new object", async () => {
    const { provider, session } = setup({ sponsorship: fakeSponsorship(), chainId: UNSPONSORED });
    const calls = [{ to: TO, data: '0x1234' }];
    const request = { from: ADDRESS, calls };

    await provider.request({ method: 'wallet_sendCalls', params: [request] });

    const forwarded = session.provider.request.mock.calls[0]?.[0];
    expect(forwarded).toStrictEqual({ method: 'wallet_sendCalls', params: [{ ...request, chainId: '0x92' }] });
    const [pinned] = forwarded?.params as [{ calls: unknown }];
    expect(pinned.calls).toBe(calls);
    expect(request).toStrictEqual({ from: ADDRESS, calls });
  });

  it('checks the requested chain as it is once the wallet chain is read', async () => {
    const { provider, session, readChainId } = setup({ sponsorship: fakeSponsorship(), chainId: UNSPONSORED });
    const request: Record<string, unknown> = { from: ADDRESS, to: TO, data: '0x1234', chainId: '0x92' };
    readChainId.mockImplementationOnce(async () => {
      request.chainId = '0x1';
      return UNSPONSORED;
    });

    await expect(provider.request(sendArgs([request]))).rejects.toThrow(
      'is for chain 1, but the wallet is on chain 146',
    );
    expect(session.provider.request).not.toHaveBeenCalled();
  });

  it('forwards a request that is not a send as the same object', async () => {
    const { provider, session } = setup({ sponsorship: fakeSponsorship() });
    const args = { method: 'personal_sign', params: ['0x1234', ADDRESS] };

    await provider.request(args);

    expect(session.provider.request.mock.calls[0]?.[0]).toBe(args);
  });

  it('rejects a batch on a sponsored chain without forwarding it', async () => {
    const sponsorship = fakeSponsorship();
    const { provider, session } = setup({ sponsorship });

    const result = provider.request({ method: 'wallet_sendCalls', params: [{ calls: [] }] });

    await expect(result).rejects.toBeInstanceOf(PrivySponsoredTransactionError);
    await expect(result).rejects.toThrow(NOT_SPONSORED_BATCH);

    expect(session.provider.request).not.toHaveBeenCalled();
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it('answers wallet_getCapabilities for a sponsored chain with no capabilities', async () => {
    const { provider, readChainId, session } = setup({ sponsorship: fakeSponsorship() });

    await expect(
      provider.request({ method: 'wallet_getCapabilities', params: [ADDRESS, ['0x2105']] }),
    ).resolves.toEqual({});

    expect(readChainId).not.toHaveBeenCalled();
    expect(session.provider.request).not.toHaveBeenCalled();
  });

  it.each([
    ['cleared (sponsored)', SPONSORED, undefined],
    ['cleared (forwarded)', UNSPONSORED, undefined],
    ['cleared, then reconnected (sponsored)', SPONSORED, fakeSession()],
    ['cleared, then reconnected (forwarded)', UNSPONSORED, fakeSession()],
  ])('fails with 4900 when the session is %s during the chain read', async (_label, chainId, next) => {
    const sponsorship = fakeSponsorship();
    const { provider, readChainId, session, setSession } = setup({ sponsorship });
    const read = Promise.withResolvers<number>();
    readChainId.mockReturnValueOnce(read.promise);

    const pending = provider.request(sendArgs()).catch(e => e);
    await vi.waitFor(() => expect(readChainId).toHaveBeenCalled());
    setSession(next);
    read.resolve(chainId);

    expect(await pending).toBeInstanceOf(ProviderDisconnectedError);
    expect(session.provider.request).not.toHaveBeenCalled();
    if (next) expect(next.provider.request).not.toHaveBeenCalled();
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it.each([
    ['sponsored', SPONSORED],
    ['forwarded', UNSPONSORED],
  ])('completes a %s send once when the wallet is replaced during the chain read', async (_label, chainId) => {
    const sponsorship = fakeSponsorship();
    const { provider, readChainId, session, setSession } = setup({ sponsorship });
    const replacement = { ...session, provider: fakeSession().provider };
    const read = Promise.withResolvers<number>();
    readChainId.mockReturnValueOnce(read.promise);

    const pending = provider.request(sendArgs());
    await vi.waitFor(() => expect(readChainId).toHaveBeenCalled());
    setSession(replacement);
    read.resolve(chainId);

    if (chainId === SPONSORED) {
      await expect(pending).resolves.toBe(HASH);
      expect(sponsorship.sender.send).toHaveBeenCalledOnce();
      expect(replacement.provider.request).not.toHaveBeenCalled();
    } else {
      await expect(pending).resolves.toBe('forwarded');
      expect(sponsorship.sender.send).not.toHaveBeenCalled();
      expect(replacement.provider.request).toHaveBeenCalledExactlyOnceWith(
        sendArgs([{ from: ADDRESS, to: TO, data: '0x1234', value: '0x1', chainId: '0x92' }]),
      );
    }
    expect(session.provider.request).not.toHaveBeenCalled();
    expect(session.pendingChains.size).toBe(0);
  });

  it.each<[string, (s: SessionView) => SessionView | undefined, number]>([
    ['sends once when the wallet is replaced', s => ({ ...s, provider: fakeSession().provider }), 1],
    ['fails with 4900 when the session is cleared', () => undefined, 0],
    ['fails with 4900 when the session is cleared, then reconnected', () => fakeSession(), 0],
  ])("%s during the sender's block read", async (_label, next, sends) => {
    const block = Promise.withResolvers<bigint>();
    const getBlockNumber = vi.fn(() => block.promise);
    const cancel = new UserRejectedRequestError(new Error('closed'));
    const sendFn = vi.fn((_tx: SponsoredTransaction): Promise<string> => Promise.reject(cancel));
    const sender = new SponsoredSender(sendFn, () => ({
      getBlockNumber,
      getTransactionReceipt: async () => null,
      getTransaction: async () => undefined,
    }));
    const { provider, session, setSession } = setup({ sponsorship: { chainIds: new Set([SPONSORED]), sender } });

    const pending = provider.request(sendArgs()).catch(e => e);
    await vi.waitFor(() => expect(getBlockNumber).toHaveBeenCalled());
    setSession(next(session));
    block.resolve(1n);

    // Privy's own answer (a cancel here) comes back only when the send reached it.
    expect(await pending).toMatchObject({ code: sends === 1 ? 4001 : 4900 });
    expect(sendFn).toHaveBeenCalledTimes(sends);
    expect(session.pendingChains.size).toBe(0);
  });

  it.each([
    ['forwarded', UNSPONSORED],
    ['sponsored', SPONSORED],
  ])('fails with 4900 and reaches no provider when the session ends as the chain read resolves (%s)', async (_label, chainId) => {
    const sponsorship = fakeSponsorship();
    const first = fakeSession();
    let session: SessionView | undefined = first;
    const { provider } = createDeferredProvider({
      switchChain: async () => undefined,
      // The disconnect lands with the read's answer, before the request resumes.
      readChainId: async () => {
        session = undefined;
        return chainId;
      },
      sponsorship,
      current: () => session,
    });

    const error = await provider.request(sendArgs()).catch(e => e);

    expect(error).toBeInstanceOf(ProviderDisconnectedError);
    expect(first.provider.request).not.toHaveBeenCalled();
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it.each([Number.NaN, 0])('refuses an invalid chain id from the wallet (%s)', async chainId => {
    const sponsorship = fakeSponsorship();
    const { provider, session } = setup({ sponsorship, chainId });

    const result = provider.request(sendArgs());

    await expect(result).rejects.toBeInstanceOf(PrivySponsoredTransactionError);
    await expect(result).rejects.toThrow('The wallet returned an invalid chain id.');

    expect(session.provider.request).not.toHaveBeenCalled();
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it('gives the sender a guard that refuses with 4900 once the session is cleared or reconnected', async () => {
    const sponsorship = fakeSponsorship();
    const { provider, session, setSession } = setup({ sponsorship });
    await provider.request(sendArgs());
    const guard = sponsorship.sender.send.mock.calls[0]?.[1];

    expect(guard).toBeTypeOf('function');
    expect(() => guard?.()).not.toThrow();
    setSession({ ...session });
    expect(() => guard?.()).not.toThrow();
    for (const next of [undefined, fakeSession()]) {
      setSession(next);
      expect(() => guard?.()).toThrow(ProviderDisconnectedError);
    }
  });

  const chainReadFailures = [
    ['a timeout', () => new PrivyTimeoutError('eth_chainId', 10_000)],
    ['an error with no code', () => new Error('rpc down')],
    ['InvalidParamsRpcError', () => new InvalidParamsRpcError(new Error('bad params'))],
  ] as const;

  it.each(
    chainReadFailures,
  )('refuses a send whose chain read fails with %s and sends nothing', async (_label, make) => {
    const sponsorship = fakeSponsorship();
    const { provider, readChainId, session } = setup({ sponsorship });
    const failure = make();
    readChainId.mockRejectedValueOnce(failure);

    const error = await provider.request(sendArgs()).catch(e => e);

    expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
    expect(error).toMatchObject({
      message: '[wallet-sdk-react/privy] Could not read the wallet chain; nothing was sent.',
      cause: failure,
      code: -32003,
    });
    expect(session.provider.request).not.toHaveBeenCalled();
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  it.each(
    chainReadFailures,
  )('makes a send whose chain read fails with %s once through a viem client', async (_label, make) => {
    const sponsorship = fakeSponsorship();
    const { provider, readChainId } = setup({ sponsorship });
    readChainId.mockImplementation(async () => {
      throw make();
    });
    const requests = vi.spyOn(provider, 'request');
    const client = createWalletClient({ account: ADDRESS, transport: custom(provider) });

    const direct = await client
      .request({ method: 'eth_sendTransaction', params: [{ from: ADDRESS, to: TO }] })
      .catch(e => e);
    const action = await client.sendTransaction({ to: TO, chain: null }).catch(e => e);

    expect(direct).toBeInstanceOf(TransactionRejectedRpcError);
    expect(action).toHaveProperty('cause', expect.any(TransactionRejectedRpcError));
    expect(readChainId).toHaveBeenCalledTimes(2);
    expect(requests.mock.calls.map(([args]) => args.method)).toEqual(['eth_sendTransaction', 'eth_sendTransaction']);
    expect(sponsorship.sender.send).not.toHaveBeenCalled();
  });

  describe('one sponsored send per session and chain', () => {
    const BUSY =
      'Another sponsored transaction from this wallet on this chain is still pending, so this one was not sent. Check the wallet on the block explorer before sending again.';
    const OTHER_SPONSORED = 42_161;

    function pendingSend() {
      const sponsorship = fakeSponsorship();
      const first = Promise.withResolvers<Hash>();
      sponsorship.sender.send.mockReturnValueOnce(first.promise);
      return { sponsorship, first };
    }

    async function expectBusy(result: Promise<unknown>) {
      const error = await result.catch(e => e);
      expect(error).toBeInstanceOf(IndeterminateOutcomeError);
      expect(error).toMatchObject({ message: BUSY, code: -32003, txHash: undefined });
      expect(error).toHaveProperty('cause', expect.any(PrivySponsoredTransactionError));
      expect(error).toHaveProperty(
        'cause.message',
        '[wallet-sdk-react/privy] Another sponsored transaction is pending; nothing was sent.',
      );
    }

    it('refuses a second send through viem with an unknown outcome in the cause chain', async () => {
      const { sponsorship, first } = pendingSend();
      const { provider } = setup({ sponsorship });
      const firstResult = provider.request(sendArgs());
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());
      const client = createWalletClient({ account: ADDRESS, transport: custom(provider) });

      const action = await client.sendTransaction({ to: TO, chain: null }).catch(e => e);
      const direct = await client
        .request({ method: 'eth_sendTransaction', params: [{ from: ADDRESS, to: TO }] })
        .catch(e => e);

      expect(direct).toBeInstanceOf(TransactionRejectedRpcError);
      for (const error of [action, direct]) expect(holdsUnknownOutcome(error)).toBe(true);
      expect(sponsorship.sender.send).toHaveBeenCalledOnce();
      first.resolve(HASH);
      await firstResult;
    });

    it('refuses a second send while the first is pending, sending nothing and keeping the first slot', async () => {
      const { sponsorship, first } = pendingSend();
      const { provider, session } = setup({ sponsorship });
      const firstResult = provider.request(sendArgs());
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());

      for (let i = 0; i < 2; i++) await expectBusy(provider.request(sendArgs()));
      expect(sponsorship.sender.send).toHaveBeenCalledOnce();
      // A refusal leaves the chain to the send that holds it.
      expect([...session.pendingChains]).toStrictEqual([SPONSORED]);

      first.resolve(HASH);
      await expect(firstResult).resolves.toBe(HASH);
      expect(session.pendingChains.size).toBe(0);
    });

    it.each([
      ['the first', 0],
      ['the second', 1],
    ] as const)('sends one of two clicks on one chain when %s reads its chain first', async (_label, winner) => {
      const { sponsorship, first } = pendingSend();
      const { provider, readChainId } = setup({ sponsorship });
      const reads = [Promise.withResolvers<number>(), Promise.withResolvers<number>()] as const;
      readChainId.mockReturnValueOnce(reads[0].promise).mockReturnValueOnce(reads[1].promise);
      const clicks = [provider.request(sendArgs()), provider.request(sendArgs())] as const;
      const loser = winner === 0 ? 1 : 0;

      reads[winner].resolve(SPONSORED);
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());
      reads[loser].resolve(SPONSORED);
      await expectBusy(clicks[loser]);

      first.resolve(HASH);
      await expect(clicks[winner]).resolves.toBe(HASH);
      expect(sponsorship.sender.send).toHaveBeenCalledOnce();
    });

    it('refuses a second send after a wallet replacement for the same address while the first polls', async () => {
      const { sponsorship, first } = pendingSend();
      const { provider, session, setSession } = setup({ sponsorship });
      const firstResult = provider.request(sendArgs());
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());

      const replacement = { ...session, provider: fakeSession().provider };
      setSession(replacement);
      expect(replacement.pendingChains.has(SPONSORED)).toBe(true);
      await expectBusy(provider.request(sendArgs()));
      expect(sponsorship.sender.send).toHaveBeenCalledOnce();

      first.resolve(HASH);
      await expect(firstResult).resolves.toBe(HASH);
    });

    it('does not block a send on another sponsored chain', async () => {
      const { sponsorship } = pendingSend();
      sponsorship.chainIds.add(OTHER_SPONSORED);
      const { provider, readChainId } = setup({ sponsorship });
      provider.request(sendArgs()).catch(() => {});
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());

      readChainId.mockResolvedValueOnce(OTHER_SPONSORED);
      await expect(provider.request(sendArgs())).resolves.toBe(HASH);
      expect(sponsorship.sender.send).toHaveBeenCalledTimes(2);
    });

    it('does not block a send after a disconnect and a fresh connect', async () => {
      const { sponsorship } = pendingSend();
      const { provider, setSession } = setup({ sponsorship });
      provider.request(sendArgs()).catch(() => {});
      await vi.waitFor(() => expect(sponsorship.sender.send).toHaveBeenCalledOnce());

      setSession(undefined);
      setSession(fakeSession());
      await expect(provider.request(sendArgs())).resolves.toBe(HASH);
      expect(sponsorship.sender.send).toHaveBeenCalledTimes(2);
    });

    it('does not let a forwarded send block a later sponsored one', async () => {
      const sponsorship = fakeSponsorship();
      const { provider, readChainId, session } = setup({ sponsorship });
      session.provider.request.mockReturnValueOnce(new Promise(() => {}));
      readChainId.mockResolvedValueOnce(UNSPONSORED);
      provider.request(sendArgs()).catch(() => {});
      await vi.waitFor(() => expect(session.provider.request).toHaveBeenCalledOnce());

      expect(session.pendingChains.size).toBe(0);
      await expect(provider.request(sendArgs())).resolves.toBe(HASH);
    });

    it.each<[string, (guard: () => void) => Promise<Hash>]>([
      ['a success', async () => HASH],
      ['a failure', () => Promise.reject(new PrivySponsoredTransactionError('The sponsored operation failed.', HASH))],
      ['an unknown outcome', () => Promise.reject(new IndeterminateOutcomeError('unknown', { cause: undefined }))],
      ['a user cancel', () => Promise.reject(new UserRejectedRequestError(new Error('closed')))],
      [
        'a head-read failure',
        () => Promise.reject(new PrivySponsoredTransactionError('Could not read the chain before sending.')),
      ],
      [
        'a guard throw',
        async guard => {
          guard();
          return HASH;
        },
      ],
    ])('frees the chain after %s', async (label, outcome) => {
      const sponsorship = fakeSponsorship();
      const { provider, session, setSession } = setup({ sponsorship });
      sponsorship.sender.send.mockImplementationOnce((_tx, guard) => {
        // The guard only refuses once the session changed; the test switches back so the same session sends again.
        if (label === 'a guard throw') setSession(fakeSession());
        try {
          return outcome(() => guard?.());
        } finally {
          setSession(session);
        }
      });
      await provider.request(sendArgs()).catch(() => {});

      expect(session.pendingChains.size).toBe(0);
      await expect(provider.request(sendArgs())).resolves.toBe(HASH);
      expect(sponsorship.sender.send).toHaveBeenCalledTimes(2);
    });

    it.each<[string, (s: ReturnType<typeof setup>) => Promise<unknown>]>([
      [
        'a failed chain read',
        s => (s.readChainId.mockRejectedValueOnce(new Error('rpc')), s.provider.request(sendArgs())),
      ],
      ['an invalid chain id', s => (s.readChainId.mockResolvedValueOnce(0), s.provider.request(sendArgs()))],
      ['a chain mismatch', s => s.provider.request(sendArgs([{ from: ADDRESS, to: TO, chainId: '0x1' }]))],
      ['invalid params', s => s.provider.request(sendArgs([{ from: ADDRESS, to: TO, input: '0x' }]))],
      ['a batch refused on a sponsored chain', s => s.provider.request({ method: 'wallet_sendCalls', params: [{}] })],
      [
        'a session change during the chain read',
        async s => {
          const read = Promise.withResolvers<number>();
          s.readChainId.mockReturnValueOnce(read.promise);
          const result = s.provider.request(sendArgs()).catch(() => {});
          s.setSession(fakeSession());
          read.resolve(SPONSORED);
          await result;
          s.setSession(s.session);
        },
      ],
    ])('leaves the chain free after %s, sending nothing', async (_label, run) => {
      const sponsorship = fakeSponsorship();
      const s = setup({ sponsorship });
      await Promise.resolve(run(s)).catch(() => {});

      expect(s.session.pendingChains.size).toBe(0);
      expect(sponsorship.sender.send).not.toHaveBeenCalled();
      await expect(s.provider.request(sendArgs())).resolves.toBe(HASH);
    });
  });

  it('keeps an unknown outcome through viem when the Privy error has a cyclic cause', async () => {
    const privyError = new Error('privy failed');
    privyError.cause = privyError;
    const sender = new SponsoredSender(
      () => Promise.reject(privyError),
      () => ({
        getBlockNumber: async () => 1n,
        getTransactionReceipt: async () => null,
        getTransaction: async () => undefined,
      }),
    );
    const { provider } = setup({ sponsorship: { chainIds: new Set([SPONSORED]), sender } });
    const client = createWalletClient({ account: ADDRESS, transport: custom(provider) });

    const error = await client.sendTransaction({ to: TO, chain: null }).catch(e => e);

    expect(error).not.toBeInstanceOf(RangeError);
    if (!(error instanceof BaseError)) throw error;
    expect(error.walk(e => e instanceof IndeterminateOutcomeError)).toBeInstanceOf(IndeterminateOutcomeError);
  });

  it.each([
    99, 100, 101,
  ])('keeps an unknown outcome through viem when the Privy error has %i cause links', async links => {
    let privyError = new Error('innermost');
    for (let i = 0; i < links; i++) privyError = new Error(`link ${i}`, { cause: privyError });
    const sender = new SponsoredSender(
      () => Promise.reject(privyError),
      () => ({
        getBlockNumber: async () => 1n,
        getTransactionReceipt: async () => null,
        getTransaction: async () => undefined,
      }),
    );
    const { provider } = setup({ sponsorship: { chainIds: new Set([SPONSORED]), sender } });
    const client = createWalletClient({ account: ADDRESS, transport: custom(provider) });

    const error = await client.sendTransaction({ to: TO, chain: null }).catch(e => e);

    expect(holdsUnknownOutcome(error)).toBe(true);
  });

  it('keeps a user cancel through viem when the Privy error has a cyclic cause', async () => {
    const cancel = Object.assign(new Error('User closed the modal'), { code: 4001 });
    cancel.cause = cancel;
    const sender = new SponsoredSender(
      () => Promise.reject(cancel),
      () => ({
        getBlockNumber: async () => 1n,
        getTransactionReceipt: async () => null,
        getTransaction: async () => undefined,
      }),
    );
    const { provider } = setup({ sponsorship: { chainIds: new Set([SPONSORED]), sender } });
    const client = createWalletClient({ account: ADDRESS, transport: custom(provider) });

    const direct = await client
      .request({ method: 'eth_sendTransaction', params: [{ from: ADDRESS, to: TO }] })
      .catch(e => e);
    const action = await client.sendTransaction({ to: TO, chain: null }).catch(e => e);

    expect(direct).toBeInstanceOf(UserRejectedRequestError);
    if (!(action instanceof BaseError)) throw action;
    expect(action.walk(e => e instanceof UserRejectedRequestError)).toBeInstanceOf(UserRejectedRequestError);
    expect(action.walk(e => e instanceof UserRejectedRequestError)).toMatchObject({ code: 4001 });
  });

  it.each<[string, (s: ReturnType<typeof setup>, privyError: Error) => void]>([
    ['wallet chain read', (s, privyError) => s.readChainId.mockRejectedValueOnce(privyError)],
    ['head read', () => undefined],
  ])('replaces a cyclic cause of a failed %s with a stand-in at the provider boundary', async (label, arrange) => {
    const privyError = new Error('rpc loop');
    privyError.cause = privyError;
    const sender = new SponsoredSender(
      () => Promise.resolve(''),
      () => ({
        getBlockNumber: () => Promise.reject(privyError),
        getTransactionReceipt: async () => null,
        getTransaction: async () => undefined,
      }),
    );
    const s = setup({ sponsorship: { chainIds: new Set([SPONSORED]), sender } });
    arrange(s, privyError);

    const error = await s.provider.request(sendArgs()).catch(e => e);

    expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
    expect(error).toHaveProperty(
      'message',
      expect.stringContaining(`Could not read ${label === 'head read' ? 'the chain' : 'the wallet chain'}`),
    );
    expect(error).toHaveProperty('cause.message', 'rpc loop');
    expect(error).not.toHaveProperty('cause.cause');
  });

  it('accepts and ignores event listeners', () => {
    const { provider } = setup();
    const listener = vi.fn();

    expect(provider.on('chainChanged', listener)).toBeUndefined();
    expect(provider.removeListener('chainChanged', listener)).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });

  describe('error codes on the sponsorship path', () => {
    const SPONSORED_RPC_ERROR_CODE = -32003;

    it('gives a refusal before sending the code viem never retries', async () => {
      const invalidChain = await setup({ sponsorship: fakeSponsorship(), chainId: 0 })
        .provider.request(sendArgs())
        .catch(e => e);
      const batch = await setup({ sponsorship: fakeSponsorship() })
        .provider.request({ method: 'wallet_sendCalls', params: [{ calls: [] }] })
        .catch(e => e);
      const badParams = await setup({ sponsorship: fakeSponsorship() })
        .provider.request(sendArgs([{ from: ADDRESS, to: TO, input: '0x' }]))
        .catch(e => e);

      for (const error of [invalidChain, batch, badParams]) {
        expect(error).toBeInstanceOf(PrivySponsoredTransactionError);
        expect(error).toMatchObject({ code: SPONSORED_RPC_ERROR_CODE });
      }
    });

    it("adds the code to the sender's own error object", async () => {
      const sponsorship = fakeSponsorship();
      const failure = new Error('unknown outcome');
      sponsorship.sender.send.mockRejectedValueOnce(failure);

      await expect(setup({ sponsorship }).provider.request(sendArgs())).rejects.toBe(failure);
      expect(failure).toMatchObject({ code: SPONSORED_RPC_ERROR_CODE });
    });

    it.each([
      ['a user cancel keeps 4001', new UserRejectedRequestError(new Error('closed')), 4001],
      ['a disconnect keeps 4900', new ProviderDisconnectedError(new Error('gone')), 4900],
    ])('%s', async (_label, failure, code) => {
      const sponsorship = fakeSponsorship();
      sponsorship.sender.send.mockRejectedValueOnce(failure);

      await expect(setup({ sponsorship }).provider.request(sendArgs())).rejects.toBe(failure);
      expect(failure.code).toBe(code);
    });

    it('leaves an error from a forwarded request as it is', async () => {
      const { provider, session } = setup({ sponsorship: fakeSponsorship(), chainId: UNSPONSORED });
      const failure = new Error('wallet refused');
      session.provider.request.mockRejectedValueOnce(failure);

      await expect(provider.request(sendArgs())).rejects.toBe(failure);
      expect(failure).not.toHaveProperty('code');
    });
  });
});
