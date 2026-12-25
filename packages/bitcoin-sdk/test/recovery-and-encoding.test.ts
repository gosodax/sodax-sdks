import { address as upstreamAddress, networks } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
  decodeBase58CheckAddress,
  decodeBech32Address,
  derivePublicKey,
  encodeBase58CheckAddress,
  encodeBech32Address,
  hash160,
  hash256,
  recoverPublicKey,
  signEcdsaRecoverable,
} from '../src/index.js';

const privateKey = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const publicKey = derivePublicKey(privateKey);

describe('recoverPublicKey', () => {
  const hash = hash256(new TextEncoder().encode('message'));
  const { signature, recovery } = signEcdsaRecoverable(hash, privateKey);

  it('returns the compressed key that signed', () => {
    expect(recoverPublicKey(hash, signature, recovery)).toEqual(publicKey);
  });

  it('returns another key for another message, and throws for a signature with no key behind it', () => {
    expect(recoverPublicKey(hash256(hash), signature, recovery)).not.toEqual(publicKey);
    expect(() => recoverPublicKey(hash, new Uint8Array(64), recovery)).toThrow();
  });
});

describe('address encoders match upstream and decode back', () => {
  const keyHash = hash160(publicKey);

  it.each([
    ['P2PKH', networks.bitcoin.pubKeyHash],
    ['P2SH', networks.bitcoin.scriptHash],
  ])('%s', (_kind, version) => {
    const encoded = encodeBase58CheckAddress(version, keyHash);
    expect(encoded).toBe(upstreamAddress.toBase58Check(Buffer.from(keyHash), version));
    expect(Array.from(decodeBase58CheckAddress(encoded).hash)).toEqual(Array.from(keyHash));
  });

  it.each([
    ['P2WPKH', 0, keyHash],
    ['P2TR', 1, publicKey.slice(1)],
  ])('%s', (_kind, version, program) => {
    const encoded = encodeBech32Address('bc', version, program);
    expect(encoded).toBe(upstreamAddress.toBech32(Buffer.from(program), version, 'bc'));
    expect(Array.from(decodeBech32Address(encoded).data)).toEqual(Array.from(program));
  });
});
