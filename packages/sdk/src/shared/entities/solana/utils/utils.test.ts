import { deflateSync } from 'node:zlib';
import { ChainKeys, spokeChainConfig } from '@sodax/types';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getAssetManagerProgram, getConnectionProgram } from './utils.js';

const RPC_URL = 'https://rpc.example';
const WALLET = 'So11111111111111111111111111111111111111112';
const { assetManager, connection } = spokeChainConfig[ChainKeys.SOLANA_MAINNET].addresses;

/** An Anchor IDL account: discriminator, authority, length, then the deflated IDL. */
const idlAccount = (address: string, instruction: string) => {
  const idl = {
    address,
    metadata: { name: 'program', version: '0.1.0', spec: '0.1.0' },
    instructions: [{ name: instruction, discriminator: [1, 2, 3, 4, 5, 6, 7, 8], accounts: [], args: [] }],
  };
  const body = deflateSync(JSON.stringify(idl));
  const header = Buffer.alloc(44);
  header.writeUInt32LE(body.length, 40);
  const data = [Buffer.concat([header, body]).toString('base64'), 'base64'];
  return { data, executable: false, lamports: 1, owner: address, rentEpoch: 0, space: 44 + body.length };
};

describe('Anchor program helpers', () => {
  let account: ReturnType<typeof idlAccount>;

  // Stubbed once: web3.js keeps the `fetch` it finds when it loads.
  beforeAll(() => {
    vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
      const { id } = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value: account } }));
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('getAssetManagerProgram builds an Anchor program from the on-chain IDL', async () => {
    account = idlAccount(assetManager, 'transfer');

    const program = await getAssetManagerProgram(WALLET, RPC_URL, assetManager);

    expect(program.programId.toBase58()).toBe(assetManager);
    expect(program.provider.publicKey?.toBase58()).toBe(WALLET);
    expect(Object.keys(program.methods)).toEqual(['transfer']);
  });

  it('getConnectionProgram builds an Anchor program from the on-chain IDL', async () => {
    account = idlAccount(connection, 'sendMessage');

    const program = await getConnectionProgram(WALLET, RPC_URL, connection);

    expect(program.programId.toBase58()).toBe(connection);
    expect(Object.keys(program.methods)).toEqual(['sendMessage']);
  });
});
