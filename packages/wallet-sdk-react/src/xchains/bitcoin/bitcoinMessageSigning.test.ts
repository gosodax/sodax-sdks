import { afterEach, describe, expect, it, vi } from 'vitest';
import { OKXXConnector } from './OKXXConnector.js';
import { UnisatXConnector } from './UnisatXConnector.js';

const LEGACY = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const SEGWIT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const TAPROOT = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  ['UniSat', () => new UnisatXConnector(), (wallet: unknown) => vi.stubGlobal('unisat', wallet)],
  ['OKX', () => new OKXXConnector(), (wallet: unknown) => vi.stubGlobal('okxwallet', { bitcoin: wallet })],
] as const)('%s signBip322Message', (_name, create, install) => {
  it.each([
    [LEGACY, 'ecdsa'],
    [SEGWIT, 'bip322-simple'],
    [TAPROOT, 'bip322-simple'],
  ])('for %s asks the wallet for %s', async (address, type) => {
    const signMessage = vi.fn(async () => 'signature');
    install({ getAccounts: async () => [address], signMessage });
    const provider = create().recreateWalletProvider({ address, xChainType: 'BITCOIN' });
    expect(await provider?.signBip322Message('0xabc')).toBe('signature');
    expect(signMessage).toHaveBeenCalledWith('0xabc', type);
  });
});
