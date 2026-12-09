import { base64 } from '@scure/base';
import { hexToBytes, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { bitcoinMpcVectors as V } from './bitcoin-mpc-test-vectors.js';
import {
  bitcoinMpcAddressFromRecipientBytes,
  bitcoinMpcIdentityBytes,
  bitcoinMpcRecipientBytes,
  bitcoinMpcSignText,
  normalizeBitcoinMpcSignature,
  parseBitcoinMpcAddress,
  verifyBitcoinMpcSignature,
} from './bitcoin-mpc-utils.js';
import { computeSignedMessageHash } from './mpc-message.js';

const hex = (s: string): Hex => `0x${s}`;
const b64 = (s: string): string => base64.encode(hexToBytes(hex(s)));

describe('parseBitcoinMpcAddress / bitcoinMpcIdentityBytes', () => {
  it('uses the 20-byte witness program for P2WPKH', () => {
    const v = V.scheme9.find(c => c.label === 'p2wpkh');
    expect(v).toBeDefined();
    expect(bitcoinMpcIdentityBytes(v?.address ?? '')).toBe(hex(v?.sender ?? ''));
  });

  it('uses the 32-byte output key for Taproot', () => {
    const v = V.scheme9.find(c => c.label === 'p2tr_default');
    expect(parseBitcoinMpcAddress(v?.address ?? '').kind).toBe('p2tr');
    expect(bitcoinMpcIdentityBytes(v?.address ?? '')).toBe(hex(v?.sender ?? ''));
  });

  it("gives a key's legacy and native SegWit addresses one identity", () => {
    // Both encode hash160 751e76e8199196d454941c45d1b3a323f1433bd6 (the BIP-173 example key).
    expect(bitcoinMpcIdentityBytes('1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH')).toBe(
      bitcoinMpcIdentityBytes('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'),
    );
  });

  it.each([
    ['P2SH', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'],
    ['P2WSH', 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3'],
    ['testnet', 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx'],
    ['garbage', 'not-an-address'],
  ])('refuses a %s sender', (_label, address) => {
    expect(() => parseBitcoinMpcAddress(address)).toThrow();
  });
});

describe('bitcoinMpcRecipientBytes', () => {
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
    expect(bitcoinMpcRecipientBytes(address)).toBe(script);
    expect(bitcoinMpcAddressFromRecipientBytes(script as Hex)).toBe(address);
  });

  it('pays a P2WSH script', () => {
    const address = 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3';
    expect(bitcoinMpcRecipientBytes(address)).toMatch(/^0x0020[0-9a-f]{64}$/);
  });

  it('refuses a testnet recipient', () => {
    expect(() => bitcoinMpcRecipientBytes('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toThrow(/mainnet/);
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
    expect(bitcoinMpcSignText(hash)).toBe(c.text);
  });
});

describe('normalizeBitcoinMpcSignature', () => {
  it('reads a BIP-322 witness as scheme 9', () => {
    const c = V.scheme9[0];
    expect(normalizeBitcoinMpcSignature(b64(c.witness))).toEqual({ scheme: 9, signature: hex(c.witness) });
  });

  it('reads a 65-byte BIP-137 signature as scheme 8', () => {
    const sig = V.scheme8.signatures[0].signature_hex;
    expect(normalizeBitcoinMpcSignature(b64(sig))).toEqual({ scheme: 8, signature: hex(sig) });
  });

  it('honours an `smp` prefix as a declared witness', () => {
    const c = V.scheme9[0];
    expect(normalizeBitcoinMpcSignature(`smp${b64(c.witness)}`).scheme).toBe(9);
  });

  it('refuses bytes that are neither form', () => {
    expect(() => normalizeBitcoinMpcSignature(base64.encode(new Uint8Array(40)))).toThrow(/neither/);
    expect(() => normalizeBitcoinMpcSignature('%%%')).toThrow(/base64/);
  });
});

describe('verifyBitcoinMpcSignature — scheme 9 (BIP-322 simple)', () => {
  it.each(V.scheme9.map(c => [c.label, c] as const))('accepts the relay withdraw vector %s', (_label, c) => {
    expect(() =>
      verifyBitcoinMpcSignature(c.text, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
    ).not.toThrow();
  });

  it.each(V.bip322Valid.map((c, i) => [i, c] as const))('accepts official valid vector %i', (_i, c) => {
    expect(() =>
      verifyBitcoinMpcSignature(c.message, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
    ).not.toThrow();
  });

  it.each(
    V.bip322Invalid.filter(c => c.witness !== '').map(c => [c.description, c] as const),
  )('refuses official invalid vector: %s', (_description, c) => {
    expect(() =>
      verifyBitcoinMpcSignature(c.message, hex(c.sender), { scheme: 9, signature: hex(c.witness) }),
    ).toThrow();
  });

  it('refuses a valid signature over a different text', () => {
    const c = V.scheme9.find(v => v.label === 'p2tr_default');
    expect(c).toBeDefined();
    const other = `${c?.text.slice(0, -1)}0`;
    expect(() =>
      verifyBitcoinMpcSignature(other, hex(c?.sender ?? ''), { scheme: 9, signature: hex(c?.witness ?? '') }),
    ).toThrow(/does not verify/);
  });
});

describe('verifyBitcoinMpcSignature — scheme 8 (BIP-137)', () => {
  const text = bitcoinMpcSignText(hex(V.scheme8.messageHash));

  it.each(V.scheme8.signatures.map(s => [s.header, s] as const))('accepts header %i', (_header, s) => {
    expect(() =>
      verifyBitcoinMpcSignature(text, hex(V.scheme8.sender), { scheme: 8, signature: hex(s.signature_hex) }),
    ).not.toThrow();
  });

  it.each(V.scheme8.rejects.map(r => [r.case, r] as const))('refuses %s', (_case, r) => {
    expect(() =>
      verifyBitcoinMpcSignature(text, hex(r.sender), { scheme: 8, signature: hex(r.signature_hex) }),
    ).toThrow();
  });

  it('refuses a BIP-137 signature for a Taproot sender', () => {
    const p2tr = V.scheme9.find(v => v.label === 'p2tr_default');
    const sig = V.scheme8.signatures[0].signature_hex;
    expect(() => verifyBitcoinMpcSignature(text, hex(p2tr?.sender ?? ''), { scheme: 8, signature: hex(sig) })).toThrow(
      /Taproot needs BIP-322/,
    );
  });
});
