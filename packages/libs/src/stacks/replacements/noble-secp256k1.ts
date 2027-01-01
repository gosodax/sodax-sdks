/**
 * Stands in for `@noble/secp256k1` 1.x, with the calls `@stacks/transactions` makes to it, on the `@noble/curves` copy
 * that viem already brings to an app.
 */
import { secp256k1 } from '@noble/curves/secp256k1';

type Hex = Uint8Array | string;

export class Signature {
  constructor(
    readonly r: bigint,
    readonly s: bigint,
  ) {}

  static fromHex(der: Hex): Signature {
    const { r, s } = secp256k1.Signature.fromDER(der);
    return new Signature(r, s);
  }

  toCompactHex(): string {
    return new secp256k1.Signature(this.r, this.s).toCompactHex();
  }
}

export const Point = {
  fromHex: (publicKey: Hex) => secp256k1.ProjectivePoint.fromHex(publicKey),
  fromSignature: (messageHash: Hex, { r, s }: Signature, recovery: number) =>
    new secp256k1.Signature(r, s).addRecoveryBit(recovery).recoverPublicKey(messageHash),
};

export const getPublicKey = (privateKey: Hex, isCompressed = false): Uint8Array =>
  secp256k1.getPublicKey(privateKey, isCompressed);

/** DER signature and recovery id, as 1.x returns them for `recovered: true`, the only way Stacks calls it. */
export function signSync(
  messageHash: Hex,
  privateKey: Hex,
  { canonical }: { canonical: boolean; recovered: true },
): [Uint8Array, number] {
  const signature = secp256k1.sign(messageHash, privateKey, { lowS: canonical });
  return [signature.toDERRawBytes(), signature.recovery];
}

export const verify = (signature: Hex, messageHash: Hex, publicKey: Hex): boolean =>
  secp256k1.verify(signature, messageHash, publicKey);

/** Stacks assigns `hmacSha256Sync` here when it loads. `@noble/curves` has its own and never reads it. */
export const utils = {
  randomBytes: (length = 32): Uint8Array => crypto.getRandomValues(new Uint8Array(length)),
  randomPrivateKey: (): Uint8Array => secp256k1.utils.randomPrivateKey(),
};
