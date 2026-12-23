import { bytesToNumberBE, numberToBytesBE } from '@noble/curves/abstract/utils';
import { secp256k1 } from '@noble/curves/secp256k1';
import type { Network } from 'bitcoinjs-lib/src/networks.js';
import { Buffer } from 'buffer';
import { encodeWif } from './address.js';
import { derivePublicKey, isPrivateKey, readTweak, signEcdsa, signSchnorr, verifyEcdsa, verifySchnorr } from './ecc.js';

/** The key pair type of `ecpair` 2, so its key pairs and ours are interchangeable. */
export interface ECPairInterface {
  publicKey: Buffer;
  privateKey?: Buffer;
  compressed: boolean;
  network: Network;
  lowR: boolean;
  getPublicKey?(): Buffer;
  toWIF(): string;
  tweak(t: Buffer): ECPairInterface;
  sign(hash: Buffer, lowR?: boolean): Buffer;
  verify(hash: Buffer, signature: Buffer): boolean;
  signSchnorr(hash: Buffer): Buffer;
  verifySchnorr(hash: Buffer, signature: Buffer): boolean;
}

const ODD_Y = 0x03;

const hasLowR = (signature: Uint8Array): boolean => signature[0] !== undefined && signature[0] <= 0x7f;

export class KeyPair implements ECPairInterface {
  readonly publicKey: Buffer;
  readonly compressed = true;
  lowR = false;

  constructor(
    readonly privateKey: Buffer,
    readonly network: Network,
  ) {
    if (privateKey.length !== 32) {
      throw new TypeError(`Expected Buffer(Length: 32), got Buffer(Length: ${privateKey.length})`);
    }
    if (!isPrivateKey(privateKey)) throw new TypeError('Private key not in range [1, n)');
    this.publicKey = Buffer.from(derivePublicKey(privateKey));
  }

  /** The x coordinate alone, as Taproot uses it. */
  get xOnlyPublicKey(): Buffer {
    return this.publicKey.subarray(1);
  }

  toWIF(): string {
    return encodeWif(this.network.wif, this.privateKey);
  }

  /** The key pair of the public key plus `t`, with the public key taken as its even-Y form (BIP-341). */
  tweak(t: Buffer): KeyPair {
    const { n } = secp256k1.CURVE;
    const scalar = bytesToNumberBE(this.privateKey);
    const evenYScalar = this.publicKey[0] === ODD_Y ? n - scalar : scalar;
    const tweaked = (evenYScalar + readTweak(t)) % n;
    if (tweaked === 0n) throw new Error('Invalid tweaked private key!');
    return new KeyPair(Buffer.from(numberToBytesBE(tweaked, 32)), this.network);
  }

  sign(hash: Buffer, lowR = this.lowR): Buffer {
    let signature = signEcdsa(hash, this.privateKey);
    const extraEntropy = Buffer.alloc(32);
    for (let counter = 1; lowR && !hasLowR(signature); counter++) {
      extraEntropy.writeUIntLE(counter, 0, 6);
      signature = signEcdsa(hash, this.privateKey, extraEntropy);
    }
    return Buffer.from(signature);
  }

  verify(hash: Buffer, signature: Buffer): boolean {
    return verifyEcdsa(hash, this.publicKey, signature);
  }

  signSchnorr(hash: Buffer): Buffer {
    return Buffer.from(signSchnorr(hash, this.privateKey));
  }

  verifySchnorr(hash: Buffer, signature: Buffer): boolean {
    return verifySchnorr(hash, this.xOnlyPublicKey, signature);
  }
}
