import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as ecc from '@bitcoinerlab/secp256k1';
import { address, networks, payments, Transaction } from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPayment } from './swap-btc.js';

const key = ECPairFactory(ecc).fromPrivateKey(Buffer.alloc(32, 1)); // throwaway key, never funded
const from = payments.p2wpkh({ pubkey: key.publicKey, network: networks.bitcoin }).address ?? '';
const RESERVE = 'bc1qmml7kkhmkaxazntnpevs4tjr9jw4r35z2ltcdy';
const MEMO = 'ab'.repeat(32);
const utxo = (value: number, confirmed = true, n = 1) => ({
  txid: String(n).repeat(64),
  vout: 0,
  value,
  status: { confirmed },
});

/** A stand-in for both servers. Overrides win; the Bitcoin side remembers what was sent. */
function mockServers(overrides: Record<string, (body: string) => Response> = {}) {
  const deadline = String(Math.floor(Date.now() / 1000) + 7_200);
  const chain = new Set<string>();
  const calls: { route: string; body: string }[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body));
  const routes: Record<string, (body: string) => Response> = {
    'GET /tokens/bitcoin-mpc': () => json([{ symbol: 'BTC', address: '0xbtc' }]),
    'GET /tokens/0x2105.base': () => json([{ symbol: 'USDC', address: '0xusdc' }]),
    'POST /quote': () => json({ quotedAmount: '1000' }),
    'GET /deadline?offsetSeconds=7200': () => json({ deadline }),
    'POST /intents': () =>
      json({
        tx: { from, to: RESERVE, value: '100000', data: MEMO, token: '0xbtc' },
        intent: { intentId: '123456789012345678901', deadline },
        relayData: { address: '0x01', payload: '0xbeef' },
      }),
    [`GET /address/${from}/utxo`]: () => json([utxo(150_000)]),
    'GET /fee-estimates': () => json({ '3': 1.2 }),
    'POST /tx': body => {
      const id = Transaction.fromHex(body).getId();
      chain.add(id);
      return new Response(id);
    },
    'POST /submit-tx': () => json({ success: true, data: { status: 'inserted', message: 'ok' } }),
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url).replace(/^https:\/\/(api\.sodax\.com\/v1\/swaps|blockstream\.info\/api)/, '');
    const route = `${init?.method ?? 'GET'} ${path}`;
    const body = String(init?.body ?? '');
    calls.push({ route, body });
    const handler = overrides[route] ?? routes[route];
    if (handler) return handler(body);
    if (route.startsWith('GET /tx/')) return new Response('', { status: chain.has(path.slice(4)) ? 200 : 404 });
    if (route.startsWith('GET /submit-tx/status?')) return json({ success: true, data: { status: 'solved' } });
    throw new Error(`Unexpected request: ${route}`);
  });
  return { calls, count: (route: string) => calls.filter(c => c.route === route).length, chain };
}

afterEach(() => vi.restoreAllMocks());

describe('buildPayment', () => {
  const pay = (amount = 100_000, data = MEMO) => buildPayment(from, { to: RESERVE, value: String(amount), data });
  const mockCoins = (coins: object[], rate = 2) =>
    mockServers({
      [`GET /address/${from}/utxo`]: () => new Response(JSON.stringify(coins)),
      'GET /fee-estimates': () => new Response(JSON.stringify({ '3': rate })),
    });

  it('pays the reserve first, then the memo, and returns the change', async () => {
    mockCoins([utxo(150_000)]);
    const signed = (await pay()).signAllInputs(key).finalizeAllInputs().extractTransaction();
    const fee = 2 * (116 + 68);
    expect(signed.outs.map(o => [o.script.toString('hex'), o.value])).toEqual([
      [address.toOutputScript(RESERVE, networks.bitcoin).toString('hex'), 100_000],
      [`6a20${MEMO}`, 0],
      [address.toOutputScript(from, networks.bitcoin).toString('hex'), 50_000 - fee],
    ]);
    expect(signed.virtualSize()).toBeLessThanOrEqual(116 + 68); // so the real fee rate is never below the estimate
  });

  it('covers its size with many inputs too', async () => {
    mockCoins([1, 2, 3, 4].map(n => utxo(30_000, true, n)));
    const signed = (await pay()).signAllInputs(key).finalizeAllInputs().extractTransaction();
    expect(signed.ins).toHaveLength(4);
    expect(signed.virtualSize()).toBeLessThanOrEqual(116 + 4 * 68);
  });

  it('never spends unconfirmed or tiny coins', async () => {
    mockCoins([utxo(500_000, false), utxo(1_000, true, 2)]);
    await expect(pay(600)).rejects.toThrow('Not enough BTC');
  });

  it('leaves out change too small to send', async () => {
    mockCoins([utxo(100_000 + 368 + 545)]);
    expect((await pay()).txOutputs).toHaveLength(2);
  });

  it('refuses a broken fee rate, a bad memo and other address types', async () => {
    for (const rate of [0, 501]) {
      mockCoins([utxo(150_000)], rate);
      await expect(pay()).rejects.toThrow('fee rate');
    }
    await expect(pay(100_000, 'zz')).rejects.toThrow('memo');
    const taproot = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
    await expect(buildPayment(taproot, { to: RESERVE, value: '100000', data: MEMO })).rejects.toThrow();
  });
});

describe('script', () => {
  const start = process.cwd();
  beforeEach(() => {
    vi.resetModules();
    process.chdir(mkdtempSync(join(tmpdir(), 'btc-swap-')));
    vi.stubEnv('BTC_WIF', key.toWIF());
    vi.stubEnv('RECIPIENT', '0x01');
    vi.stubEnv('SODAX_API_KEY', 'sodax_test');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    process.chdir(start);
    vi.unstubAllEnvs();
  });
  const run = async () => {
    vi.resetModules();
    await import('./script.js');
  };

  it('quotes, builds, sends, submits and follows a swap', async () => {
    const server = mockServers();
    await run();
    const body = (route: string) => JSON.parse(server.calls.find(c => c.route === route)?.body ?? '');
    expect(body('POST /intents')).toMatchObject({ srcAddress: from, inputAmount: '100000', minOutputAmount: '980' });
    expect(body('POST /submit-tx')).toEqual({
      txHash: [...server.chain][0],
      srcChainKey: 'bitcoin-mpc',
      walletAddress: from,
      intent: { intentId: '123456789012345678901', deadline: expect.any(String) },
      relayData: '0xbeef',
    });
    expect(existsSync('btc-swap.json')).toBe(false);
  });

  it('pays once when the run after a failed submit resumes', async () => {
    let down = true;
    const server = mockServers({
      'POST /submit-tx': () => (down ? new Response('down', { status: 503 }) : new Response('{"success":true}')),
    });
    await expect(run()).rejects.toThrow('503');
    down = false;
    await run();
    expect(server.count('POST /tx')).toBe(1);
    expect(server.count('POST /intents')).toBe(1);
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
    const sent = server.calls.filter(c => c.route === 'POST /tx').map(c => c.body);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  it('does not send a swap that is about to expire', async () => {
    const server = mockServers({ 'POST /tx': () => new Response('timeout', { status: 504 }) });
    await expect(run()).rejects.toThrow('did not accept');
    const saved = JSON.parse(readFileSync('btc-swap.json', 'utf8'));
    writeFileSync('btc-swap.json', JSON.stringify({ ...saved, intent: { ...saved.intent, deadline: '1' } }));
    await expect(run()).rejects.toThrow('Too late to send');
    expect(server.count('POST /tx')).toBe(1);
  });

  it('keeps the saved swap when it failed', async () => {
    mockServers();
    const real = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).includes('/submit-tx/status')
        ? new Response('{"success":true,"data":{"status":"failed"}}')
        : (real?.(url, init) ?? new Response()),
    );
    await run();
    expect(existsSync('btc-swap.json')).toBe(true);
  });
});
