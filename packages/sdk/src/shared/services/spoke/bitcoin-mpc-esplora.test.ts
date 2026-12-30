import { afterEach, describe, expect, it, vi } from 'vitest';
import { BitcoinBroadcastRejectedError, createEsploraClient, MAX_FEE_RATE_SAT_VB } from './bitcoin-mpc-esplora.js';

const BASE = 'https://esplora.test/api';
const TXID = 'a'.repeat(64);

/** Serves one canned reply per path; records the URLs requested so trailing-slash trimming can be checked. */
function stubFetch(reply: (path: string, init?: RequestInit) => Response): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      return reply(url.slice(url.indexOf('/api') + '/api'.length), init);
    }),
  );
  return urls;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const text = (body: string, status = 200) => new Response(body, { status });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createEsploraClient — reads', () => {
  it('trims trailing slashes from the base URL so paths are not doubled', async () => {
    const urls = stubFetch(() => json([]));
    await createEsploraClient(`${BASE}///`).getUtxos('bc1qexample');
    expect(urls[0]).toBe(`${BASE}/address/bc1qexample/utxo`);
  });

  it('getUtxos parses and coerces values to bigint', async () => {
    stubFetch(() => json([{ txid: TXID, vout: 2, value: 40_000, status: { confirmed: true } }]));
    const utxos = await createEsploraClient(BASE).getUtxos('bc1qexample');
    expect(utxos).toEqual([{ txid: TXID, vout: 2, value: 40_000n, confirmed: true }]);
  });

  it('getUtxos rejects a malformed txid rather than shaping a transaction from it', async () => {
    stubFetch(() => json([{ txid: 'XYZ', vout: 0, value: 1, status: { confirmed: true } }]));
    await expect(createEsploraClient(BASE).getUtxos('bc1qexample')).rejects.toThrow(/txid is not 64/);
  });

  it('getFeeRate rounds up, floors at 1, and rejects an estimate over the cap', async () => {
    stubFetch(() => json({ '3': 2.1 }));
    expect(await createEsploraClient(BASE).getFeeRate()).toBe(3);
    stubFetch(() => json({ '3': 0.2 }));
    expect(await createEsploraClient(BASE).getFeeRate()).toBe(1);
    stubFetch(() => json({ '3': MAX_FEE_RATE_SAT_VB + 1 }));
    await expect(createEsploraClient(BASE).getFeeRate()).rejects.toThrow(/over 500/);
  });

  it('getTxStatus maps 404 to null and reads a confirmed status', async () => {
    stubFetch(() => text('not found', 404));
    expect(await createEsploraClient(BASE).getTxStatus(TXID)).toBeNull();
    stubFetch(() => json({ confirmed: true, block_height: 900_000 }));
    expect(await createEsploraClient(BASE).getTxStatus(TXID)).toEqual({ confirmed: true, blockHeight: 900_000 });
  });

  it('hasTx asks for the transaction itself, because /status answers 200 for an unknown one', async () => {
    const urls = stubFetch(() => text('Transaction not found', 404));
    expect(await createEsploraClient(BASE).hasTx(TXID)).toBe(false);
    expect(urls).toEqual([`${BASE}/tx/${TXID}`]);
    stubFetch(() => json({ txid: TXID, status: { confirmed: false } }));
    expect(await createEsploraClient(BASE).hasTx(TXID)).toBe(true);
  });

  it('hasTx throws when the answer does not settle it', async () => {
    stubFetch(() => text('busy', 503));
    await expect(createEsploraClient(BASE).hasTx(TXID)).rejects.toThrow(/HTTP 503/);
    stubFetch(() => json({ confirmed: false }));
    await expect(createEsploraClient(BASE).hasTx(TXID)).rejects.toThrow(/is not this transaction/);
  });

  it('getConfirmedSpender names the transaction that spent a coin once it confirmed', async () => {
    const spender = 'd'.repeat(64);
    const urls = stubFetch(() => json({ spent: true, txid: spender, vin: 0, status: { confirmed: true } }));
    expect(await createEsploraClient(BASE).getConfirmedSpender(TXID, 1)).toBe(spender);
    expect(urls).toEqual([`${BASE}/tx/${TXID}/outspend/1`]);

    for (const open of [{ spent: false }, { spent: true, txid: spender, vin: 0, status: { confirmed: false } }]) {
      stubFetch(() => json(open));
      expect(await createEsploraClient(BASE).getConfirmedSpender(TXID, 1)).toBeUndefined();
    }
    stubFetch(() => json({}));
    await expect(createEsploraClient(BASE).getConfirmedSpender(TXID, 1)).rejects.toThrow(/does not say/);
  });

  it('getTxHex rejects a non-hex body', async () => {
    stubFetch(() => text('not hex at all'));
    await expect(createEsploraClient(BASE).getTxHex(TXID)).rejects.toThrow(/not hex/);
  });
});

describe('createEsploraClient — broadcast', () => {
  it('returns the node txid on success', async () => {
    stubFetch(() => text(TXID));
    expect(await createEsploraClient(BASE).broadcast('00')).toBe(TXID);
  });

  it.each([
    ['a -26 policy rejection', 'sendrawtransaction RPC error: {"code":-26,"message":"dust"}'],
    ['a -22 undecodable transaction', 'sendrawtransaction RPC error: {"code":-22,"message":"TX decode failed"}'],
    ['the plain-text format', 'sendrawtransaction RPC error -26: min relay fee not met, 100 < 150'],
  ])('throws a definite rejection for %s', async (_label, body) => {
    stubFetch(() => text(body, 400));
    await expect(createEsploraClient(BASE).broadcast('00')).rejects.toBeInstanceOf(BitcoinBroadcastRejectedError);
  });

  it.each([
    [
      '-25, also given once the transaction confirmed and its outputs were spent',
      'sendrawtransaction RPC error: {"code":-25,"message":"bad-txns-inputs-missingorspent"}',
    ],
    ['-25 in plain text', 'sendrawtransaction RPC error -25: bad-txns-inputs-missingorspent'],
    ['-27, already in chain', 'sendrawtransaction RPC error: {"code":-27,"message":"txn-already-known"}'],
    ['a reply without a node code', 'dust limit reached'],
  ])('keeps %s uncertain, not a definite rejection', async (_label, body) => {
    stubFetch(() => text(body, 400));
    const err = await createEsploraClient(BASE)
      .broadcast('00')
      .catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(BitcoinBroadcastRejectedError);
  });

  it('keeps a 5xx uncertain, since the node may still have accepted the transaction', async () => {
    stubFetch(() => text('connection reset', 502));
    const err = await createEsploraClient(BASE)
      .broadcast('00')
      .catch(e => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(BitcoinBroadcastRejectedError);
  });
});
