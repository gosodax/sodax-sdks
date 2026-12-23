import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createDevWalletProvider, parseDevWalletInfo } from './provider.ts';

const URL = 'http://127.0.0.1:9010';
const ADDRESS = '0x00000000000000000000000000000000000000aa';
const SONIC = 146;
const BASE = 8453;

let storage;
let signerCalls;
let signerReply;

beforeEach(() => {
  storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
  };
  signerCalls = [];
  signerReply = { result: '0xresult' };
  globalThis.fetch = async (url, init) => {
    signerCalls.push({ url, ...JSON.parse(init.body) });
    return { json: async () => signerReply };
  };
});

const create = () => createDevWalletProvider({ url: URL, address: ADDRESS, chainIds: [SONIC, BASE] });
const record = (provider, event) => {
  const calls = [];
  provider.on(event, (...args) => calls.push(args));
  return calls;
};

describe('dev wallet page provider', () => {
  it('starts on the first allowed chain, disconnected', async () => {
    const provider = create();
    assert.equal(await provider.request({ method: 'eth_chainId' }), '0x92');
    assert.deepEqual(await provider.request({ method: 'eth_accounts' }), []);
  });

  it('connects, emits accountsChanged and connect, and is remembered across reloads', async () => {
    const provider = create();
    const accounts = record(provider, 'accountsChanged');
    const connect = record(provider, 'connect');
    assert.deepEqual(await provider.request({ method: 'eth_requestAccounts' }), [ADDRESS]);
    assert.deepEqual(accounts, [[[ADDRESS]]]);
    assert.deepEqual(connect, [[{ chainId: '0x92' }]]);
    assert.deepEqual(await create().request({ method: 'eth_accounts' }), [ADDRESS]);
  });

  it('disconnects on revoke', async () => {
    const provider = create();
    await provider.request({ method: 'eth_requestAccounts' });
    const accounts = record(provider, 'accountsChanged');
    await provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] });
    assert.deepEqual(accounts, [[[]]]);
    assert.deepEqual(await create().request({ method: 'eth_accounts' }), []);
  });

  it('switches to an allowed chain and emits chainChanged once', async () => {
    const provider = create();
    const changes = record(provider, 'chainChanged');
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
    assert.equal(await provider.request({ method: 'eth_chainId' }), '0x2105');
    assert.deepEqual(changes, [['0x2105']]);
  });

  it('refuses a chain outside the allowlist with 4902 and malformed params with -32602', async () => {
    const provider = create();
    await assert.rejects(provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] }), {
      code: 4902,
    });
    await assert.rejects(provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0x1' }] }), {
      code: 4902,
    });
    await assert.rejects(provider.request({ method: 'wallet_switchEthereumChain', params: [] }), { code: -32602 });
    assert.equal(await provider.request({ method: 'eth_chainId' }), '0x92');
  });

  it('forwards other methods to the signer with the current chain and passes its errors through', async () => {
    const provider = create();
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
    assert.equal(await provider.request({ method: 'eth_blockNumber' }), '0xresult');
    assert.deepEqual(signerCalls.at(-1), {
      url: URL,
      id: signerCalls.at(-1).id,
      method: 'eth_blockNumber',
      params: [],
      chainId: BASE,
    });

    signerReply = { error: { code: 4001, message: 'Dev wallet refused: value is above the cap' } };
    await assert.rejects(provider.request({ method: 'eth_sendTransaction', params: [{}] }), {
      code: 4001,
      message: /above the cap/,
    });
  });
});

describe('parseDevWalletInfo', () => {
  it('accepts the signer result and rejects anything else', () => {
    assert.deepEqual(parseDevWalletInfo({ address: ADDRESS, chainIds: [SONIC] }), {
      address: ADDRESS,
      chainIds: [SONIC],
    });
    for (const bad of [
      null,
      {},
      { address: ADDRESS },
      { address: 1, chainIds: [] },
      { address: ADDRESS, chainIds: ['146'] },
    ]) {
      assert.throws(() => parseDevWalletInfo(bad), /unexpected dev_wallet_info/);
    }
  });
});
