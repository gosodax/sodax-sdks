import { bytesToNumberBE } from '@noble/curves/abstract/utils';
import { schnorr, secp256k1 } from '@noble/curves/secp256k1';

const EVEN_Y = 0x02;

const liftX = (xOnly: Uint8Array) => secp256k1.ProjectivePoint.fromHex(Uint8Array.from([EVEN_Y, ...xOnly]));

function isXOnlyPoint(xOnly: Uint8Array): boolean {
  try {
    liftX(xOnly);
    return xOnly.length === 32;
  } catch {
    return false;
  }
}

export function readTweak(tweak: Uint8Array): bigint {
  const scalar = bytesToNumberBE(tweak);
  if (tweak.length !== 32 || scalar >= secp256k1.CURVE.n) throw new Error('Expected Tweak');
  return scalar;
}

/** The curve operations bitcoinjs-lib asks `initEccLib` for. */
export const ecc = {
  isXOnlyPoint,
  xOnlyPointAddTweak(xOnly: Uint8Array, tweak: Uint8Array): { parity: 0 | 1; xOnlyPubkey: Uint8Array } | null {
    if (!isXOnlyPoint(xOnly)) throw new Error('Expected Point');
    const { BASE, ZERO } = secp256k1.ProjectivePoint;
    const scalar = readTweak(tweak);
    const point = liftX(xOnly);
    const tweaked = scalar === 0n ? point : point.add(BASE.multiply(scalar));
    if (tweaked.equals(ZERO)) return null;
    const [prefix, ...xOnlyPubkey] = tweaked.toRawBytes(true);
    return { parity: prefix === EVEN_Y ? 0 : 1, xOnlyPubkey: Uint8Array.from(xOnlyPubkey) };
  },
};

export const isPrivateKey = (privateKey: Uint8Array): boolean => secp256k1.utils.isValidPrivateKey(privateKey);

/** The 33-byte compressed public key. */
export function derivePublicKey(privateKey: Uint8Array): Uint8Array {
  if (!isPrivateKey(privateKey)) throw new Error('Expected Private');
  return secp256k1.getPublicKey(privateKey, true);
}

/** The 64-byte `r || s`, low-S and deterministic (RFC 6979). */
export const signEcdsa = (hash: Uint8Array, privateKey: Uint8Array, extraEntropy?: Uint8Array): Uint8Array =>
  secp256k1.sign(hash, privateKey, { extraEntropy }).toCompactRawBytes();

export function signEcdsaRecoverable(
  hash: Uint8Array,
  privateKey: Uint8Array,
): { signature: Uint8Array; recovery: number } {
  const signature = secp256k1.sign(hash, privateKey);
  return { signature: signature.toCompactRawBytes(), recovery: signature.recovery };
}

/** The 33-byte compressed public key behind a recoverable `r || s` signature; throws when there is none. */
export const recoverPublicKey = (hash: Uint8Array, signature: Uint8Array, recovery: number): Uint8Array =>
  secp256k1.Signature.fromCompact(signature).addRecoveryBit(recovery).recoverPublicKey(hash).toRawBytes(true);

export const verifyEcdsa = (hash: Uint8Array, publicKey: Uint8Array, signature: Uint8Array): boolean =>
  secp256k1.verify(signature, hash, publicKey);

export const signSchnorr = (hash: Uint8Array, privateKey: Uint8Array): Uint8Array => schnorr.sign(hash, privateKey);

export const verifySchnorr = (hash: Uint8Array, xOnly: Uint8Array, signature: Uint8Array): boolean =>
  schnorr.verify(signature, hash, xOnly);
