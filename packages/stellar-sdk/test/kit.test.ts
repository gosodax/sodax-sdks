import { describe, expect, it } from 'vitest';
import { StellarWalletsKit } from '../src/vendor/stellar-wallets-kit/kit.js';
import { ModuleType, Networks, type ModuleInterface } from '../src/vendor/stellar-wallets-kit/types.js';

function fakeModule(productId: string, isAvailable: () => Promise<boolean>): ModuleInterface {
  const unused = () => Promise.reject(new Error('not used'));
  return {
    moduleType: ModuleType.HOT_WALLET,
    productId,
    productName: productId,
    productUrl: `https://${productId}.example`,
    productIcon: '',
    isAvailable,
    getAddress: unused,
    signTransaction: unused,
    signMessage: unused,
  };
}

describe('StellarWalletsKit.getSupportedWallets', () => {
  it('marks a wallet whose availability check fails as unavailable and keeps the others', async () => {
    const kit = new StellarWalletsKit({
      network: Networks.PUBLIC,
      modules: [
        fakeModule('ok', () => Promise.resolve(true)),
        fakeModule('rejects', () => Promise.reject(new Error('extension messaging error'))),
        fakeModule('throws', () => {
          throw new Error('sync failure');
        }),
      ],
    });

    const wallets = await kit.getSupportedWallets();

    expect(wallets.map(w => [w.id, w.isAvailable])).toEqual([
      ['ok', true],
      ['rejects', false],
      ['throws', false],
    ]);
  });

  it('marks a wallet whose availability check never settles as unavailable', async () => {
    const kit = new StellarWalletsKit({
      network: Networks.PUBLIC,
      modules: [fakeModule('hangs', () => new Promise<boolean>(() => {}))],
    });

    const wallets = await kit.getSupportedWallets();

    expect(wallets).toEqual([expect.objectContaining({ id: 'hangs', isAvailable: false })]);
  });
});
