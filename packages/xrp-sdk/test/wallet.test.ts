import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { Wallet } from '../src/index.js';

describe('Wallet', () => {
  it('keeps the private key out of logs and serialized copies', () => {
    const wallet = new Wallet(new Uint8Array(16).fill(0x11));
    expect(JSON.parse(JSON.stringify(wallet))).toEqual({ publicKey: wallet.publicKey, address: wallet.address });
    expect(inspect(wallet, { showHidden: true, depth: null })).not.toMatch(/privateKey|Uint8Array/);
  });
});
