import { KeyPair } from '@sodax/bitcoin-sdk';
import type { BtcAddressType } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import type { BitcoinWalletsKit } from './types.js';
import v2 from './v2-outputs.fixture.json' with { type: 'json' };

const PRIVATE_KEY = `0x${'11223344556677889900aabbccddeeff'.repeat(2)}` as const;
const ADDRESS_TYPES = ['P2PKH', 'P2SH', 'P2WPKH', 'P2TR'] as const satisfies BtcAddressType[];

const { BitcoinWalletProvider } = await import('./BTCWalletProvider.js');
const bitcoin = await import('bitcoinjs-lib');

const makeProvider = (addressType: BtcAddressType, defaults?: { defaultFinalize?: boolean }) =>
  new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: PRIVATE_KEY,
    network: 'MAINNET',
    addressType,
    defaults,
  });

describe('private-key wallet, against the outputs of @sodax/wallet-sdk-core 2.4.0', () => {
  it.each(ADDRESS_TYPES)('%s: same address, public key and ECDSA message signature', async addressType => {
    const expected = v2.results[addressType];
    const provider = makeProvider(addressType);

    expect(await provider.getWalletAddress()).toBe(expected.address);
    expect(await provider.getPublicKey()).toBe(expected.publicKey);
    expect(await provider.signEcdsaMessage('sodax')).toBe(expected.ecdsa);
  });

  // Taproot signatures contain random data, so they are checked below instead.
  it.each(['P2PKH', 'P2SH', 'P2WPKH'] as const)('%s: same BIP-322 signature, PSBT and transaction', async type => {
    const expected = v2.results[type];
    const provider = makeProvider(type);

    expect(await provider.signBip322Message('sodax')).toBe(expected.bip322);
    expect(await provider.signTransaction(expected.psbt, false)).toBe(expected.signedPsbt);
    expect(await provider.signTransaction(expected.psbt)).toBe(expected.transaction);
  });

  it('P2TR: signs a transaction with the tweaked key and a 65-byte BIP-322 signature', async () => {
    const { psbt } = v2.results.P2TR;
    const provider = makeProvider('P2TR');

    const transaction = bitcoin.Transaction.fromHex(await provider.signTransaction(psbt));
    expect(transaction.ins[0]?.witness.map(item => item.length)).toEqual([64]);
    // One witness item, 65 bytes long, ending with SIGHASH_ALL.
    const signature = Buffer.from(await provider.signBip322Message('sodax'), 'base64');
    expect([signature.length, signature[0], signature[1], signature.at(-1)]).toEqual([67, 1, 65, 1]);
  });
});

describe('BitcoinWalletProvider', () => {
  const { psbt, signedPsbt, transaction } = v2.results.P2WPKH;

  it('sets up the curve library of the bitcoinjs-lib copy it shares with the app', () => {
    const internalPubkey = Buffer.from(v2.results.P2TR.publicKey, 'hex');
    expect(bitcoin.payments.p2tr({ internalPubkey }).address).toBe(v2.results.P2TR.address);
  });

  it('returns payments that the bitcoinjs-lib functions of the app accept', () => {
    const provider = makeProvider('P2SH');
    const internalPubkey = Buffer.from(v2.results.P2TR.publicKey, 'hex');
    const keyPair = new KeyPair(Buffer.from(PRIVATE_KEY.slice(2), 'hex'), bitcoin.networks.bitcoin);

    const { redeem, address } = provider.getPayment(keyPair, 'P2SH');
    expect(bitcoin.payments.p2sh({ redeem }).address).toBe(address);
    expect(provider.getPayment(keyPair, 'P2TR').internalPubkey).toEqual(internalPubkey);
    expect(provider.getPayment(keyPair, 'P2WPKH').network).toBe(bitcoin.networks.bitcoin);
  });

  it('finalizes by default, and lets the call override defaults.defaultFinalize', async () => {
    expect(await makeProvider('P2WPKH', { defaultFinalize: false }).signTransaction(psbt)).toBe(signedPsbt);
    expect(await makeProvider('P2WPKH', { defaultFinalize: false }).signTransaction(psbt, true)).toBe(transaction);
    expect(await makeProvider('P2WPKH', { defaultFinalize: true }).signTransaction(psbt, false)).toBe(signedPsbt);
  });

  it.each([
    ['finalized', bitcoin.Psbt.fromBase64(signedPsbt).finalizeAllInputs().toHex()],
    ['signed but not finalized', bitcoin.Psbt.fromBase64(signedPsbt).toHex()],
  ])('extracts the transaction from the %s PSBT a browser wallet returns', async (_label, returned) => {
    const walletsKit: BitcoinWalletsKit = {
      getAccounts: vi.fn(async () => [v2.results.P2WPKH.address]),
      signPsbt: vi.fn(async () => ({ psbtHex: returned })),
      signMessage: vi.fn(),
      signEcdsaMessage: vi.fn(),
      signBip322Message: vi.fn(),
      getPublicKey: vi.fn(),
    };
    const provider = new BitcoinWalletProvider({ type: 'BROWSER_EXTENSION', walletsKit, network: 'MAINNET' });

    expect(provider.chainType).toBe('BITCOIN');
    expect(await provider.getWalletAddress()).toBe(v2.results.P2WPKH.address);
    expect(await provider.signTransaction(psbt)).toBe(transaction);
    expect(await provider.signTransaction(psbt, false)).toBe(returned);
  });

  it('rejects a private key outside the curve order with the error of v2', () => {
    const privateKey = `0x${'00'.repeat(32)}` as const;
    expect(() => new BitcoinWalletProvider({ type: 'PRIVATE_KEY', privateKey, network: 'MAINNET' })).toThrow(
      'Private key not in range [1, n)',
    );
  });
});
