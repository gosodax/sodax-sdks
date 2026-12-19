import { afterEach, describe, expect, it, vi } from 'vitest';
import { internal, keyPairFromSeed, SendMode, TonClient, WalletContractV4 } from '../src/wallet.js';

const ENDPOINT = 'https://toncenter.example/api/v2/jsonRPC';
const keyPair = keyPairFromSeed(Buffer.from('07'.repeat(32), 'hex'));
const wallet = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });

type Call = { method: string; params: Record<string, unknown>; headers: Headers };

function stubToncenter(results: Record<string, unknown>, status = 200): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const { method, params } = JSON.parse(String(init.body));
      calls.push({ method, params, headers: new Headers(init.headers) });
      const ok = method in results;
      return new Response(JSON.stringify(ok ? { ok, result: results[method] } : { ok, error: 'unknown method' }), {
        status,
      });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TonClient and wallet-v4R2 over toncenter', () => {
  it('reads seqno 0 without a get-method call while the wallet is not deployed', async () => {
    const calls = stubToncenter({ getAddressInformation: { state: 'uninitialized' } });
    await expect(wallet.getSeqno(new TonClient({ endpoint: ENDPOINT }))).resolves.toBe(0);
    expect(calls.map(c => c.method)).toEqual(['getAddressInformation']);
    expect(calls[0]?.params).toEqual({ address: wallet.address.toString() });
  });

  it('reads the seqno get method of a deployed wallet and sends the API key', async () => {
    const calls = stubToncenter({
      getAddressInformation: { state: 'active' },
      runGetMethod: { exit_code: 0, gas_used: 1, stack: [['num', '0x2a']] },
    });
    await expect(wallet.getSeqno(new TonClient({ endpoint: ENDPOINT, apiKey: 'key' }))).resolves.toBe(42);
    expect(calls[1]?.params).toEqual({ address: wallet.address.toString(), method: 'seqno', stack: [] });
    expect(calls.every(c => c.headers.get('X-API-Key') === 'key')).toBe(true);
  });

  it('throws on a failed get method, an unknown state and an error response', async () => {
    const client = new TonClient({ endpoint: ENDPOINT });
    stubToncenter({ getAddressInformation: { state: 'active' }, runGetMethod: { exit_code: 11, stack: [] } });
    await expect(wallet.getSeqno(client)).rejects.toThrow('exit_code: 11');
    stubToncenter({ getAddressInformation: { state: 'nonexist' } });
    await expect(wallet.getSeqno(client)).rejects.toThrow('Unsupported state');
    stubToncenter({ getAddressInformation: { state: 'active' } }, 500);
    await expect(wallet.getSeqno(client)).rejects.toThrow('Received error');
  });

  it.each([
    ['uninitialized', true],
    ['active', false],
  ] as const)('sends the transfer to a %s wallet with StateInit attached: %s', async (state, deploy) => {
    const calls = stubToncenter({ getAddressInformation: { state }, sendBoc: { '@type': 'ok' } });
    const args = {
      seqno: 3,
      timeout: 1767225600,
      secretKey: keyPair.secretKey,
      sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
      messages: [internal({ to: wallet.address, value: 1n, bounce: false })],
    };
    await wallet.sendTransfer(new TonClient({ endpoint: ENDPOINT }), args);
    const expected = wallet.externalTransferBoc(wallet.createTransfer(args), deploy).toString('base64');
    expect(calls.map(c => c.method)).toEqual(['getAddressInformation', 'sendBoc']);
    expect(calls[1]?.params).toEqual({ boc: expected });
  });
});
