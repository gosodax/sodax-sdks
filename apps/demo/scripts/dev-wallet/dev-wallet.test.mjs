import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createAuditLog } from './audit.mjs';
import { DEFAULT_CHAIN_CAPS, loadConfig, parseChainCaps } from './config.mjs';
import { CHAIN_NOT_ALLOWED, createDevWalletHandler, REFUSED, UNSUPPORTED } from './handler.mjs';
import { findFilesContaining, KEY_ENV, keyNeedle } from './scan.mjs';
import { createDevWalletServer } from './server.mjs';

const ORIGIN = 'http://localhost:3000';
const BASE = 8453;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-wallet-test-'));
const privateKey = generatePrivateKey();
const account = privateKeyToAccount(privateKey);

function setup() {
  const auditPath = path.join(tmp, `audit-${Math.random()}.jsonl`);
  const sent = [];
  const reads = [];
  const chains = new Map([
    [
      BASE,
      {
        maxValueWei: parseEther('0.006'),
        publicClient: { request: async req => (reads.push(req), '0x1') },
        walletClient: { sendTransaction: async tx => (sent.push(tx), '0xhash') },
      },
    ],
  ]);
  const audit = createAuditLog(auditPath);
  const handle = createDevWalletHandler({ account, chains, audit });
  const auditLines = () =>
    fs.existsSync(auditPath)
      ? fs
          .readFileSync(auditPath, 'utf8')
          .trim()
          .split('\n')
          .map(l => JSON.parse(l))
      : [];
  return { handle, sent, reads, audit, auditPath, auditLines };
}

const rejectsWith = (promise, code) => assert.rejects(promise, error => error.code === code);

describe('dev wallet handler', () => {
  it('sends a transaction under the cap on an allowed chain and logs it', async () => {
    const { handle, sent, auditLines } = setup();
    const tx = { from: account.address, to: '0x0000000000000000000000000000000000000001', value: '0x1' };
    const hash = await handle({ method: 'eth_sendTransaction', params: [tx], chainId: BASE, origin: ORIGIN });
    assert.equal(hash, '0xhash');
    assert.equal(sent[0].value, 1n);
    assert.deepEqual(
      auditLines().map(l => [l.method, l.outcome, l.origin]),
      [['eth_sendTransaction', 'signed', ORIGIN]],
    );
  });

  it('refuses a transaction above the cap and logs the refusal', async () => {
    const { handle, sent, auditLines } = setup();
    const value = `0x${(parseEther('0.006') + 1n).toString(16)}`;
    await rejectsWith(
      handle({
        method: 'eth_sendTransaction',
        params: [{ to: account.address, value }],
        chainId: BASE,
        origin: ORIGIN,
      }),
      REFUSED,
    );
    assert.equal(sent.length, 0);
    assert.equal(auditLines()[0].outcome, 'refused');
  });

  it('refuses signing on a chain outside the allowlist', async () => {
    const { handle, auditLines } = setup();
    await rejectsWith(
      handle({ method: 'personal_sign', params: ['0x68656c6c6f', account.address], chainId: 1, origin: ORIGIN }),
      CHAIN_NOT_ALLOWED,
    );
    assert.equal(auditLines()[0].outcome, 'refused');
  });

  it('refuses typed data whose domain names a chain outside the allowlist', async () => {
    const { handle } = setup();
    const typed = {
      domain: { chainId: 1 },
      types: { EIP712Domain: [{ name: 'chainId', type: 'uint256' }], Msg: [{ name: 'a', type: 'uint256' }] },
      primaryType: 'Msg',
      message: { a: 1 },
    };
    await rejectsWith(
      handle({ method: 'eth_signTypedData_v4', params: [account.address, JSON.stringify(typed)], chainId: BASE }),
      CHAIN_NOT_ALLOWED,
    );
  });

  it('refuses requests for another address', async () => {
    const { handle } = setup();
    const other = privateKeyToAccount(generatePrivateKey()).address;
    await rejectsWith(handle({ method: 'personal_sign', params: ['0x00', other], chainId: BASE }), REFUSED);
  });

  it('signs a message with the dev key', async () => {
    const { handle } = setup();
    const signature = await handle({
      method: 'personal_sign',
      params: ['0x68656c6c6f', account.address],
      chainId: BASE,
    });
    assert.equal(signature, await account.signMessage({ message: { raw: '0x68656c6c6f' } }));
  });

  it('refuses raw-hash signing and wallet batch methods', async () => {
    const { handle } = setup();
    await rejectsWith(handle({ method: 'eth_sign', params: [], chainId: BASE }), UNSUPPORTED);
    await rejectsWith(handle({ method: 'wallet_sendCalls', params: [], chainId: BASE }), UNSUPPORTED);
  });

  it('forwards reads to the chain RPC without logging them', async () => {
    const { handle, reads, auditLines } = setup();
    await handle({ method: 'eth_blockNumber', params: [], chainId: BASE });
    assert.deepEqual(reads, [{ method: 'eth_blockNumber', params: [] }]);
    assert.equal(auditLines().length, 0);
  });
});

describe('dev wallet server', () => {
  let ctx;
  let server;
  let port;
  before(async () => {
    ctx = setup();
    server = createDevWalletServer({ handle: ctx.handle, origins: [ORIGIN], audit: ctx.audit });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });
  after(() => server.close());

  // Sends one request to the loopback server and resolves its status, headers and parsed JSON body.
  const send = ({ method = 'POST', path = '/', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path, headers }, res => {
        let text = '';
        res.on('data', chunk => {
          text += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) }));
      });
      req.on('error', reject);
      req.end(body);
    });
  const post = (body, headers = {}) =>
    send({ headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: JSON.stringify(body) });

  it('answers the allowed origin', async () => {
    const res = await post({ id: 1, method: 'dev_wallet_info' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json().result, { address: account.address, chainIds: [BASE] });
    assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  });

  it('refuses and logs another origin', async () => {
    const res = await post({ id: 1, method: 'eth_accounts' }, { origin: 'http://evil.test' });
    assert.equal(res.status, 403);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(ctx.auditLines().at(-1).reason, 'origin or host not allowed');
  });

  it('answers a body that is not a request object with 400 and keeps serving', async () => {
    for (const body of ['null', '[]', '7'])
      assert.equal((await send({ headers: { origin: ORIGIN }, body })).status, 400);
    assert.equal((await post({ id: 1, method: 'dev_wallet_info' })).status, 200);
  });

  it('refuses a request without an origin', async () => {
    const res = await send({ body: '{}' });
    assert.equal(res.status, 403);
  });

  it('answers the health probe without auditing it', async () => {
    const before = ctx.auditLines().length;
    const res = await send({ method: 'GET', path: '/health' });
    assert.equal(res.status, 200);
    assert.equal(ctx.auditLines().length, before);
  });

  it('refuses a request for another Host, as a DNS-rebinding page would send', async () => {
    const res = await send({
      headers: { host: `rebind.test:${port}`, origin: ORIGIN },
      body: '{"method":"eth_accounts"}',
    });
    assert.equal(res.status, 403);
  });

  it('never writes the key to the audit log', async () => {
    await post({ id: 2, method: 'personal_sign', params: ['0x00', account.address], chainId: BASE });
    await post({ id: 3, method: 'eth_sendTransaction', params: [{ value: '0xffffffffffffffff' }], chainId: BASE });
    assert.deepEqual(findFilesContaining([ctx.auditPath], [keyNeedle(privateKey)]), []);
    assert.ok(ctx.auditLines().length >= 2);
  });
});

describe('dev wallet config', () => {
  it('parses the default chain caps', () => {
    assert.deepEqual(
      parseChainCaps(DEFAULT_CHAIN_CAPS).map(c => c.chainId),
      [146, 8453, 42161],
    );
  });

  it('rejects an unknown chain and a malformed key', () => {
    assert.throws(() => parseChainCaps('424242424242:1'), /Unknown chain id/);
    assert.throws(() => loadConfig({ [KEY_ENV]: '0x1234' }), /64 hex characters/);
    assert.throws(() => loadConfig({}), /is not set/);
  });

  it('makes a fresh key in ephemeral mode', () => {
    assert.notEqual(loadConfig({}, { ephemeral: true }).privateKey, loadConfig({}, { ephemeral: true }).privateKey);
  });
});
