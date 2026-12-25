import { base64 } from '@scure/base';
import { encodeBech32Address } from '@sodax/bitcoin-sdk';
import { hexToBytes, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { bitcoinVectors as V } from './bitcoin-test-vectors.js';
import {
  bitcoinAddressFromRecipientBytes,
  bitcoinIdentityBytes,
  bitcoinRecipientBytes,
  parseBitcoinAddress,
} from '../../delivery/bitcoin.js';
import { bitcoinSignText, normalizeBitcoinSignature, verifyBitcoinSignature } from './bitcoin-utils.js';
import { computeSignedMessageHash } from '../../shared/services/spoke/mpc-message.js';

const hex = (s: string): Hex => `0x${s}`;
const b64 = (s: string): string => base64.encode(hexToBytes(hex(s)));

describe('parseBitcoinAddress / bitcoinIdentityBytes', () => {
  it('uses the 20-byte witness program for P2WPKH', () => {
    const v = V.scheme9.find(c => c.label === 'p2wpkh');
    expect(v).toBeDefined();
    expect(bitcoinIdentityBytes(v?.address ?? '')).toBe(hex(v?.sender ?? ''));
  });

  it('uses the 32-byte output key for Taproot', () => {
    const v = V.scheme9.find(c => c.label === 'p2tr_default');
    expect(parseBitcoinAddress(v?.address ?? '').kind).toBe('p2tr');
    expect(bitcoinIdentityBytes(v?.address ?? '')).toBe(hex(v?.sender ?? ''));
  });

  it("gives a key's legacy and native SegWit addresses one identity", () => {
    // Both encode hash160 751e76e8199196d454941c45d1b3a323f1433bd6 (the BIP-173 example key).
    expect(bitcoinIdentityBytes('1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH')).toBe(
      bitcoinIdentityBytes('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'),
    );
  });

  it.each([
    ['P2SH', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'],
    ['P2WSH', 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3'],
    ['testnet', 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx'],
    ['garbage', 'not-an-address'],
  ])('refuses a %s sender', (_label, address) => {
    expect(() => parseBitcoinAddress(address)).toThrow();
  });
});

it('refuses a Taproot output key that is not on the curve, which nobody can spend', () => {
  const offCurve = encodeBech32Address('bc', 1, Buffer.from('05'.padStart(64, '0'), 'hex'));
  expect(() => parseBitcoinAddress(offCurve)).toThrow();
  expect(() => bitcoinRecipientBytes(offCurve)).toThrow();
});

describe('bitcoinRecipientBytes', () => {
  it.each([
    ['P2PKH', '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH', '0x76a914751e76e8199196d454941c45d1b3a323f1433bd688ac'],
    ['P2SH', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', '0xa914b472a266d0bd89c13706a4132ccfb16f7c3b9fcb87'],
    ['P2WPKH', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', '0x0014751e76e8199196d454941c45d1b3a323f1433bd6'],
    [
      'P2TR',
      'bc1p2yt8xuv22yy2jhtlg957eyucfsf5wdegtq0gy6khz57hmkv2jrps2xhc5e',
      '0x5120511673718a5108a95d7f4169ec93984c13473728581e826ad7153d7dd98a90c3',
    ],
  ])('pays the %s scriptPubKey and decodes back', (_label, address, script) => {
    expect(bitcoinRecipientBytes(address)).toBe(script);
    expect(bitcoinAddressFromRecipientBytes(script as Hex)).toBe(address);
  });

  it('pays a P2WSH script', () => {
    const address = 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3';
    expect(bitcoinRecipientBytes(address)).toMatch(/^0x0020[0-9a-f]{64}$/);
  });

  it('refuses a testnet recipient', () => {
    expect(() => bitcoinRecipientBytes('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toThrow(/mainnet/);
  });
});

describe('withdraw message hash', () => {
  it.each(V.scheme9.map(c => [c.label, c] as const))('matches the relay for %s', (_label, c) => {
    const hash = computeSignedMessageHash({
      to: hex(c.message.to),
      data: hex(c.message.data),
      nonce: BigInt(c.message.nonce),
      chainId: BigInt(c.message.chain_id),
      sender: hex(c.sender),
    });
    expect(hash).toBe(hex(c.messageHash));
    expect(bitcoinSignText(hash)).toBe(c.text);
  });
});

describe('normalizeBitcoinSignature', () => {
  it('reads a BIP-322 witness as scheme 9', () => {
    const c = V.scheme9[0];
    expect(normalizeBitcoinSignature(b64(c.witness))).toEqual({ scheme: 9, signature: hex(c.witness) });
  });

  it('reads a 65-byte BIP-137 signature as scheme 8', () => {
    const sig = V.scheme8.signatures[0].signature_hex;
    expect(normalizeBitcoinSignature(b64(sig))).toEqual({ scheme: 8, signature: hex(sig) });
  });

  it('honours an `smp` prefix as a declared witness', () => {
    const c = V.scheme9[0];
    expect(normalizeBitcoinSignature(`smp${b64(c.witness)}`).scheme).toBe(9);
  });

  it('refuses bytes that are neither form', () => {
    expect(() => normalizeBitcoinSignature(base64.encode(new Uint8Array(40)))).toThrow(/neither/);
    expect(() => normalizeBitcoinSignature('%%%')).toThrow(/base64/);
  });
});

describe('verifyBitcoinSignature — scheme 9 (BIP-322 simple)', () => {
  it.each(V.scheme9.map(c => [c.label, c] as const))('accepts the relay withdraw vector %s', async (_label, c) => {
    await expect(
      verifyBitcoinSignature(c.text, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
    ).resolves.toBeUndefined();
  });

  it.each(V.bip322Valid.map((c, i) => [i, c] as const))('accepts official valid vector %i', async (_i, c) => {
    await expect(
      verifyBitcoinSignature(c.message, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
    ).resolves.toBeUndefined();
  });

  it.each(V.bip322Invalid.filter(c => c.witness !== '').map(c => [c.description, c] as const))(
    'refuses official invalid vector: %s',
    async (_description, c) => {
      await expect(
        verifyBitcoinSignature(c.message, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
      ).rejects.toThrow();
    },
  );

  it('refuses a valid signature over a different text', async () => {
    const c = V.scheme9.find(v => v.label === 'p2tr_default');
    expect(c).toBeDefined();
    const other = `${c?.text.slice(0, -1)}0`;
    await expect(
      verifyBitcoinSignature(other, hex(c?.sender ?? ''), { scheme: 9, signature: hex(c?.witness ?? '') }),
    ).rejects.toThrow(/does not verify/);
  });
});

describe('verifyBitcoinSignature — scheme 8 (BIP-137)', () => {
  const text = bitcoinSignText(hex(V.scheme8.messageHash));

  it.each(V.scheme8.signatures.map(s => [s.header, s] as const))('accepts header %i', async (_header, s) => {
    await expect(
      verifyBitcoinSignature(text, hex(V.scheme8.sender), { scheme: 8, signature: hex(s.signature_hex) }),
    ).resolves.toBeUndefined();
  });

  it.each(V.scheme8.rejects.map(r => [r.case, r] as const))('refuses %s', async (_case, r) => {
    await expect(
      verifyBitcoinSignature(text, hex(r.sender), { scheme: 8, signature: hex(r.signature_hex) }),
    ).rejects.toThrow();
  });

  it('refuses a BIP-137 signature for a Taproot sender', async () => {
    const p2tr = V.scheme9.find(v => v.label === 'p2tr_default');
    const sig = V.scheme8.signatures[0].signature_hex;
    await expect(
      verifyBitcoinSignature(text, hex(p2tr?.sender ?? ''), { scheme: 8, signature: hex(sig) }),
    ).rejects.toThrow(/Taproot needs BIP-322/);
  });
});
