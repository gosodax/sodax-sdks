import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSignedBitcoinTx } from '@sodax/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const PRIVATE_KEY = '01'.repeat(32); // throwaway key, never funded
const PUBLIC_KEY = '031b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f';
const FROM = 'bc1q0xcqpzrky6eff2g52qdye53xkk9jxkvrh6yhyw';
const RESERVE = 'bc1qmml7kkhmkaxazntnpevs4tjr9jw4r35z2ltcdy';
const FILE = 'btc-swap.json';

const MEMO = 'ab'.repeat(32);
const OWN_SCRIPT = '16001479b000887626b294a914501a4cd226b58b235983';
/** Three outputs: 100,000 sats to the reserve, the memo, and 49,000 sats of change. */
const OUTPUTS = [
  '03a086010000000000160014deffeb5afbb74dd14d730e590aae432c9d51c682',
  `0000000000000000226a20${MEMO}`,
  `68bf000000000000${OWN_SCRIPT}`,
].join('');
/** The unsigned payment the API returns: one coin of 150,000 sats that belongs to `FROM`. */
const PSBT = Buffer.from(
  [
    `70736274ff01009c0200000001${'11'.repeat(32)}0000000000ffffffff${OUTPUTS}00000000`, // the transaction
    `0001011ff049020000000000${OWN_SCRIPT}00000000`, // the coin it spends
  ].join(''),
  'hex',
).toString('base64');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const token = (symbol: string, chainKey: string) => ({
  symbol,
  name: symbol,
  decimals: 8,
  address: `0x${symbol.toLowerCase()}`,
  chainKey,
  hubAsset: '0x0a',
  vault: '0x0b',
});
const createdSwap = (tx: object = { psbt: PSBT }) => {
  const deadline = String(Math.floor(Date.now() / 1000) + 7_200);
  return {
    tx: { from: FROM, to: RESERVE, value: '100000', data: MEMO, token: '0xbtc', ...tx },
    intent: {
      intentId: '123456789012345678901',
      creator: '0x0c',
      inputToken: '0x0d',
      outputToken: '0x0e',
      inputAmount: '100000',
      minOutputAmount: '980',
      deadline,
      allowPartialFill: false,
      srcChain: '322',
      dstChain: '30',
      srcAddress: '0x01',
      dstAddress: '0x02',
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    },
    relayData: { address: '0x01', payload: '0xbeef' },
  };
};
const statusAnswer = (data: object) =>
  json({ success: true, data: { txHash: 'x', srcChainKey: 'bitcoin-mpc', processingAttempts: 1, ...data } });

type Handler = (body: string) => Response;

/** A stand-in for both servers. Overrides win; the Bitcoin side remembers what was sent. */
function mockServers(overrides: Record<string, Handler> = {}) {
  const chain = new Set<string>();
  const calls: { route: string; body: string; apiKey: string | null }[] = [];
  const routes: Record<string, Handler> = {
    'GET /tokens/bitcoin-mpc': () => json([token('BTC', 'bitcoin-mpc')]),
    'GET /tokens/0x2105.base': () => json([token('USDC', '0x2105.base')]),
    'POST /quote': () => json({ quotedAmount: '1000' }),
    'GET /deadline?offsetSeconds=7200': () => json({ deadline: '1900000000' }),
    'POST /intents': () => json(createdSwap()),
    'GET /tx': () => new Response('', { status: 404 }),
    'POST /tx': body => {
      const { txHash } = readSignedBitcoinTx(body);
      chain.add(txHash);
      return new Response(txHash);
    },
    'POST /submit-tx': () => json({ success: true, data: { status: 'inserted', message: 'ok' } }),
    'GET /submit-tx/status': () => statusAnswer({ status: 'solved' }),
    ...overrides,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url).replace(/^https:\/\/(api\.sodax\.com\/v1\/swaps|blockstream\.info\/api)/, '');
    const route = `${init?.method ?? 'GET'} ${path}`.replace(/^(GET \/submit-tx\/status)\?.*/, '$1');
    const body = String(init?.body ?? '');
    calls.push({ route, body, apiKey: new Headers(init?.headers).get('x-api-key') });
    if (chain.has(path.replace('/tx/', ''))) return new Response('{}');
    const handler = routes[route.replace(/^GET \/tx\/.*/, 'GET /tx')];
    if (!handler) throw new Error(`Unexpected request: ${route}`);
    return handler(body);
  });
  const bodies = (route: string) => calls.filter(c => c.route === route).map(c => c.body);
  return { calls, chain, bodies, count: (route: string) => bodies(route).length };
}

const start = process.cwd();
beforeEach(() => {
  process.chdir(mkdtempSync(join(tmpdir(), 'btc-swap-')));
  vi.stubEnv('SODAX_API_KEY', 'sodax_test');
  vi.stubEnv('BTC_PRIVATE_KEY', PRIVATE_KEY);
  vi.stubEnv('RECIPIENT', '0x01');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  process.chdir(start);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Runs the script from the top, as `npx tsx` does. */
async function run() {
  vi.resetModules();
  await import('./swap-btc.js');
}
const saved = () => JSON.parse(readFileSync(FILE, 'utf8'));

describe('the Bitcoin quickstart script', () => {
  it('quotes, signs, sends, submits and follows a swap', async () => {
    const server = mockServers();
    await run();
    expect(JSON.parse(server.bodies('POST /intents')[0] ?? '')).toMatchObject({
      srcAddress: FROM,
      srcPublicKey: PUBLIC_KEY,
      inputAmount: '100000',
      minOutputAmount: '980',
      deadline: '1900000000',
      allowPartialFill: false,
    });
    expect(server.bodies('POST /tx')[0]).toContain(OUTPUTS); // signed without a change
    expect(JSON.parse(server.bodies('POST /submit-tx')[0] ?? '')).toEqual({
      txHash: [...server.chain][0],
      srcChainKey: 'bitcoin-mpc',
      walletAddress: FROM,
      intent: { ...createdSwap().intent, deadline: expect.any(String) },
      relayData: '0xbeef',
    });
    expect(server.calls.find(c => c.route === 'POST /intents')?.apiKey).toBe('sodax_test');
    expect(server.calls.find(c => c.route === 'POST /tx')?.apiKey).toBeNull();
    expect(existsSync(FILE)).toBe(false);
  });

  it('saves the signed payment before sending it', async () => {
    let savedAtSend: unknown;
    const server = mockServers({
      'POST /tx': () => {
        savedAtSend = saved();
        return new Response('ok');
      },
    });
    await run();
    expect(savedAtSend).toMatchObject({
      rawTx: server.bodies('POST /tx')[0],
      submission: { walletAddress: FROM, relayData: '0xbeef' },
    });
  });

  it.each<[string, Record<string, Handler>, string]>([
    ['BTC is not listed', { 'GET /tokens/bitcoin-mpc': () => json([]) }, 'not in the swap list'],
    ['the swap cannot be created', { 'POST /intents': () => json({ message: 'no coins' }, 422) }, '422'],
    ['there is no payment to sign', { 'POST /intents': () => json(createdSwap({})) }, 'psbt'],
  ])('sends and saves nothing when %s', async (_label, overrides, error) => {
    const server = mockServers(overrides);
    await expect(run()).rejects.toThrow();
    await expect(run()).rejects.toSatisfy(e => JSON.stringify([String(e), e]).includes(error));
    expect(server.count('POST /tx')).toBe(0);
    expect(existsSync(FILE)).toBe(false);
  });

  it('pays once when the run after a failed submit resumes', async () => {
    let down = true;
    const accepted = { success: true, data: { status: 'inserted', message: 'ok' } };
    const server = mockServers({ 'POST /submit-tx': () => (down ? json({}, 503) : json(accepted)) });
    await expect(run()).rejects.toThrow('503');
    down = false;
    await run();
    expect(server.count('POST /tx')).toBe(1);
    expect(server.count('POST /intents')).toBe(1);
  });

  it('keeps the saved swap when the server does not accept it', async () => {
    mockServers({
      'POST /submit-tx': () => json({ success: false, data: { status: 'inserted', message: 'not accepted' } }),
    });
    await expect(run()).rejects.toThrow('not accepted');
    expect(existsSync(FILE)).toBe(true);
  });

  it('sends the same transaction again when the first send was lost', async () => {
    let lost = true;
    const server = mockServers({
      'POST /tx': () => {
        if (!lost) return new Response('ok');
        lost = false;
        return new Response('timeout', { status: 504 });
      },
    });
    await expect(run()).rejects.toThrow('did not accept');
    expect(server.count('POST /submit-tx')).toBe(0);
    await run();
    const sent = server.bodies('POST /tx');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  it('does not send while it cannot read the Bitcoin network', async () => {
    const server = mockServers({ 'GET /tx': () => new Response('', { status: 500 }) });
    await expect(run()).rejects.toThrow('Cannot read');
    expect(server.count('POST /tx')).toBe(0);
  });

  it('does not send a swap that is about to expire', async () => {
    const server = mockServers({ 'POST /tx': () => new Response('timeout', { status: 504 }) });
    await expect(run()).rejects.toThrow('did not accept');
    const swap = saved();
    swap.submission.intent.deadline = String(Math.floor(Date.now() / 1000) + 3_000);
    writeFileSync(FILE, JSON.stringify(swap));
    await expect(run()).rejects.toThrow('Too late to send');
    expect(server.count('POST /tx')).toBe(1);
  });

  it('still submits a late swap whose BTC was sent', async () => {
    let down = true;
    const accepted = { success: true, data: { status: 'inserted', message: 'ok' } };
    const server = mockServers({ 'POST /submit-tx': () => (down ? json({}, 503) : json(accepted)) });
    await expect(run()).rejects.toThrow('503');
    const swap = saved();
    swap.submission.intent.deadline = '1';
    writeFileSync(FILE, JSON.stringify(swap));
    down = false;
    await run();
    expect(server.count('POST /submit-tx')).toBe(2);
  });

  it.each([
    ['failed', { status: 'failed', userMessage: 'expired' }, ['failed', 'expired']],
    ['stopped', { status: 'relaying', abandonedAt: '2026-01-01T00:00:00Z' }, ['stopped', '']],
  ])('ends and keeps the saved swap when it %s', async (_label, data, printed) => {
    mockServers({ 'GET /submit-tx/status': () => statusAnswer(data) });
    await run();
    expect(console.log).toHaveBeenLastCalledWith(...printed);
    expect(existsSync(FILE)).toBe(true);
  });

  it('keeps checking while the swap is in progress or the status cannot be read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const answers = [statusAnswer({ status: 'pending' }), json({}, 404), statusAnswer({ status: 'solved' })];
    const server = mockServers({ 'GET /submit-tx/status': () => answers.shift() ?? json({}, 500) });
    const done = run();
    await vi.waitFor(() => expect(server.count('GET /submit-tx/status')).toBe(1));
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    expect(server.count('GET /submit-tx/status')).toBe(3);
    expect(existsSync(FILE)).toBe(false);
  });
});
