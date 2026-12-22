import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection, PublicKey } from '../src/index.js';

const loaded = vi.hoisted(() => ({ count: 0 }));
vi.mock('../src/on-demand/web3.js', async importOriginal => {
  loaded.count += 1;
  return importOriginal();
});

const key = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const SIGNATURE = '5'.repeat(87);
const context = { slot: 7 };

/** Answers each RPC method from `replies`; a function reply is called once per request. */
function serve(replies: Record<string, unknown>) {
  const methods: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    const { id, method }: { id: string; method: string } = JSON.parse(String(init?.body));
    methods.push(method);
    const reply = replies[method];
    const result: unknown = typeof reply === 'function' ? reply() : reply;
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  return { fetch, methods };
}

describe('load on demand', () => {
  it('serves the calls SODAX makes without loading web3.js, and loads it for any other call', async () => {
    const { fetch, methods } = serve({ getBalance: { context, value: 5 }, getSlot: 123 });
    const connection = createConnection('https://rpc.example', { fetch });
    expect(await connection.getBalance(key)).toBe(5);
    expect(loaded.count).toBe(0);

    expect(await connection.getSlot()).toBe(123);
    expect(loaded.count).toBe(1);
    expect(methods).toEqual(['getBalance', 'getSlot']);
  });

  it('hands a built-in call to web3.js when it gets arguments the built-in one does not support', async () => {
    const { fetch } = serve({ getBalance: { context, value: 5 } });
    const connection = createConnection('https://rpc.example', { fetch });
    expect(await connection.getBalance(key, { minContextSlot: 3, commitment: 'finalized' })).toBe(5);
    const body: unknown = JSON.parse(String(fetch.mock.lastCall?.[1]?.body));
    expect(body).toMatchObject({ params: [key.toBase58(), { commitment: 'finalized', minContextSlot: 3 }] });
  });

  it('rejects getTransaction below the confirmed commitment, as web3.js does', async () => {
    const connection = createConnection('https://rpc.example', { commitment: 'processed', fetch: serve({}).fetch });
    await expect(connection.getTransaction(SIGNATURE, { maxSupportedTransactionVersion: 0 })).rejects.toThrow(
      'Using Connection with default commitment: `processed`, but method requires at least `confirmed`',
    );
  });

  it('returns subscription ids synchronously and unsubscribes by them', async () => {
    const connection = createConnection('https://rpc.example', { wsEndpoint: 'wss://127.0.0.1:1' });
    const ids = [connection.onSlotChange(() => {}), connection.onRootChange(() => {})];
    expect(new Set(ids).size).toBe(2);
    await expect(connection.removeRootChangeListener(ids[1] ?? -1)).resolves.toBeUndefined();
    await expect(connection.removeSlotChangeListener(ids[0] ?? -1)).resolves.toBeUndefined();
  });
});

describe('transport', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects endpoints that are not HTTP', () => {
    expect(() => createConnection('ftp://rpc.example')).toThrow('Endpoint URL must start with `http:` or `https:`.');
  });

  it('retries HTTP 429 with a doubling delay, then succeeds', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const fetch: typeof globalThis.fetch = async () => {
      calls += 1;
      if (calls < 4) return new Response('slow down', { status: 429, statusText: 'Too Many Requests' });
      return Response.json({ jsonrpc: '2.0', id: '1', result: { context, value: 1 } });
    };
    const balance = createConnection('https://rpc.example', { fetch }).getBalance(key);
    await vi.advanceTimersByTimeAsync(500 + 1000 + 1999);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(await balance).toBe(1);
    expect(logged).toHaveBeenCalledWith('Server responded with 429 Too Many Requests.  Retrying after 2000ms delay...');
  });

  it('gives up on HTTP 429 after five tries, or at once when retrying is off', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('no', { status: 429, statusText: 'Busy' }));
    const failed = expect(createConnection('https://rpc.example', { fetch }).getBalance(key)).rejects.toThrow(
      '429 Busy: no',
    );
    await vi.runAllTimersAsync();
    await failed;
    expect(fetch).toHaveBeenCalledTimes(5);

    fetch.mockClear();
    const config = { fetch, disableRetryOnRateLimit: true };
    await expect(createConnection('https://rpc.example', config).getBalance(key)).rejects.toThrow('429 Busy: no');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('sends custom headers and applies fetchMiddleware', async () => {
    const { fetch } = serve({ getBalance: { context, value: 1 } });
    const connection = createConnection('https://rpc.example', {
      fetch,
      httpHeaders: { 'x-token': 'abc' },
      fetchMiddleware: (url, init, next) => next(`${String(url)}/proxied`, init),
    });
    await connection.getBalance(key);
    expect(fetch).toHaveBeenCalledWith(
      'https://rpc.example/proxied',
      expect.objectContaining({ headers: { 'Content-Type': 'application/json', 'x-token': 'abc' } }),
    );
  });

  it('rejects a malformed response', async () => {
    const { fetch } = serve({ getBalance: { context, value: 'lots' } });
    await expect(createConnection('https://rpc.example', { fetch }).getBalance(key)).rejects.toThrow(
      'Unexpected getBalance',
    );
  });
});

describe('confirmTransaction', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const strategy = { signature: SIGNATURE, blockhash: key.toBase58(), lastValidBlockHeight: 100 };
  const statuses = (...levels: (string | null)[]) => {
    const queue = [...levels];
    return () => {
      const confirmationStatus = queue.length > 1 ? queue.shift() : queue[0];
      return {
        context,
        value: [confirmationStatus ? { err: null, confirmationStatus, slot: 1, confirmations: 1 } : null],
      };
    };
  };
  const confirm = (replies: Record<string, unknown>, commitment: 'processed' | 'confirmed' | 'finalized') => {
    const { fetch, methods } = serve({ getBlockHeight: 50, ...replies });
    const result = createConnection('https://rpc.example', { fetch }).confirmTransaction(strategy, commitment);
    return { result, polls: () => methods.filter(method => method === 'getSignatureStatuses').length };
  };

  it.each([
    ['processed', 2],
    ['confirmed', 3],
    ['finalized', 4],
  ] as const)('waits for %s', async (commitment, expectedPolls) => {
    const getSignatureStatuses = statuses(null, 'processed', 'confirmed', 'finalized');
    const { result, polls } = confirm({ getSignatureStatuses }, commitment);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toEqual({ context, value: { err: null } });
    expect(polls()).toBe(expectedPolls);
  });

  it('returns the error of a failed transaction', async () => {
    const err = { InstructionError: [0, { Custom: 1 }] };
    const failed = { context, value: [{ err, confirmationStatus: 'confirmed' }] };
    expect(await confirm({ getSignatureStatuses: failed }, 'confirmed').result).toEqual({ context, value: { err } });
  });

  it('throws once the blockhash has expired', async () => {
    const { result } = confirm({ getSignatureStatuses: statuses(null), getBlockHeight: 101 }, 'confirmed');
    await expect(result).rejects.toMatchObject({
      name: 'TransactionExpiredBlockheightExceededError',
      message: `Signature ${SIGNATURE} has expired: block height exceeded.`,
    });
  });

  it('does not call a transaction expired while its status is unknown', async () => {
    let calls = 0;
    const recovers = () => {
      calls += 1;
      if (calls < 4) throw new Error('offline');
      return statuses('confirmed')();
    };
    const landed = confirm({ getSignatureStatuses: recovers, getBlockHeight: 101 }, 'confirmed');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await landed.result).toEqual({ context, value: { err: null } });

    const offline = () => {
      throw new Error('offline');
    };
    const unknown = confirm({ getSignatureStatuses: offline, getBlockHeight: 101 }, 'confirmed');
    const rejection = expect(unknown.result).rejects.toThrow('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    await rejection;
  });

  it('keeps polling through RPC failures', async () => {
    let calls = 0;
    const flaky = () => {
      calls += 1;
      if (calls < 3) throw new Error('offline');
      return statuses('confirmed')();
    };
    const { result } = confirm({ getSignatureStatuses: flaky }, 'confirmed');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toEqual({ context, value: { err: null } });
  });

  it('rejects signatures that are not 64 base58 bytes', async () => {
    const connection = createConnection('https://rpc.example');
    await expect(connection.confirmTransaction({ ...strategy, signature: '0' })).rejects.toThrow(
      'signature must be base58 encoded: 0',
    );
    await expect(connection.confirmTransaction({ ...strategy, signature: 'abc' })).rejects.toThrow(
      'signature has invalid length',
    );
  });
});
