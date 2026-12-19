import { Buffer } from 'buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';

const FRIENDLY = 'EQDtFpEwcFAEcRe5mLVh2N6C0x-_hJEM7W61_JLnSF74p4q2';

describe('without a global Buffer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads both entries and builds, serializes and signs', async () => {
    vi.stubGlobal('Buffer', undefined);
    vi.resetModules();

    const { Address, beginCell, Cell } = await import('../src/index.js');
    const { keyPairFromSeed, sign } = await import('../src/wallet.js');

    const address = Address.parse(FRIENDLY);
    const cell = beginCell().storeUint(7, 32).storeAddress(address).endCell();
    const [parsed] = Cell.fromBoc(cell.toBoc());
    const keys = keyPairFromSeed(Buffer.alloc(32, 1));

    expect(parsed?.hash()).toEqual(cell.hash());
    expect(address.toString()).toBe(FRIENDLY);
    expect(sign(cell.hash(), keys.secretKey)).toHaveLength(64);
  });
});
