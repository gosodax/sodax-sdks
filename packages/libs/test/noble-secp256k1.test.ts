import { createHash, createHmac } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1';
import * as upstream from '@noble/secp256k1';
import { beforeAll, describe, expect, it } from 'vitest';
import * as replacement from '../src/stacks/replacements/noble-secp256k1.js';

const sha256 = (text: string) => new Uint8Array(createHash('sha256').update(text).digest());
const cases = Array.from({ length: 30 }, (_, index) => ({
  index,
  privateKey: sha256(`key ${index}`),
  messageHash: sha256(`message ${index}`),
}));
const [privateKey, messageHash] = [sha256('key'), sha256('message')];
const canonical = { canonical: true, recovered: true } as const;

describe('the replacement of @noble/secp256k1 1.7.1', () => {
  beforeAll(() => {
    upstream.utils.hmacSha256Sync = (key, ...messages) => {
      const hmac = createHmac('sha256', key);
      for (const message of messages) hmac.update(message);
      return new Uint8Array(hmac.digest());
    };
  });

  it.each(cases)('derives the same public keys for case $index', ({ privateKey }) => {
    expect(replacement.getPublicKey(privateKey, true)).toEqual(upstream.getPublicKey(privateKey, true));
    expect(replacement.getPublicKey(privateKey)).toEqual(upstream.getPublicKey(privateKey));
  });

  it.each(cases)(
    'signs case $index to the same bytes, and both read, recover and verify it alike',
    ({ privateKey, messageHash }) => {
      const [der, recovery] = replacement.signSync(messageHash, privateKey, canonical);
      expect([der, recovery]).toEqual(upstream.signSync(messageHash, privateKey, canonical));

      const signature = replacement.Signature.fromHex(der);
      const expected = upstream.Signature.fromHex(der);
      expect(signature.toCompactHex()).toBe(expected.toCompactHex());

      const publicKey = upstream.getPublicKey(privateKey, true);
      for (const isCompressed of [true, false]) {
        const recovered = replacement.Point.fromSignature(messageHash, signature, recovery).toHex(isCompressed);
        expect(recovered).toBe(upstream.Point.fromSignature(messageHash, expected, recovery).toHex(isCompressed));
        expect(replacement.Point.fromHex(publicKey).toHex(isCompressed)).toBe(recovered);
      }
      expect(replacement.verify(der, messageHash, publicKey)).toBe(true);
      expect(replacement.verify(der, sha256('another message'), publicKey)).toBe(false);
    },
  );

  it('verifies a signature with a high s as upstream does', () => {
    const { r, s } = secp256k1.sign(messageHash, privateKey);
    const highS = new secp256k1.Signature(r, secp256k1.CURVE.n - s).toDERRawBytes();
    const publicKey = upstream.getPublicKey(privateKey, true);

    expect(replacement.verify(highS, messageHash, publicKey)).toBe(upstream.verify(highS, messageHash, publicKey));
  });

  it('refuses the private keys and recovery ids upstream refuses', () => {
    for (const bad of [new Uint8Array(32), new Uint8Array(32).fill(0xff), new Uint8Array(31).fill(1)]) {
      expect(() => upstream.getPublicKey(bad, true)).toThrow();
      expect(() => replacement.getPublicKey(bad, true)).toThrow();
      expect(() => upstream.signSync(messageHash, bad, canonical)).toThrow();
      expect(() => replacement.signSync(messageHash, bad, canonical)).toThrow();
    }
    const [der] = replacement.signSync(messageHash, privateKey, canonical);
    expect(() => upstream.Point.fromSignature(messageHash, upstream.Signature.fromHex(der), 4)).toThrow();
    expect(() => replacement.Point.fromSignature(messageHash, replacement.Signature.fromHex(der), 4)).toThrow();
  });

  it('makes random keys it can use', () => {
    expect(replacement.getPublicKey(replacement.utils.randomPrivateKey(), true)).toHaveLength(33);
    expect(replacement.utils.randomBytes(7)).toHaveLength(7);
  });
});
