import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { Address } from './Address.js';
import { base64ToUint8Array, uint8ArrayToBase64, uint8ArrayToHex } from '../../utils/encoding.js';

export class PublicKey {
  private readonly key: Uint8Array;

  private constructor(key: Uint8Array) {
    this.key = key;
  }

  static fromBase64(publicKey: string): PublicKey {
    return new PublicKey(base64ToUint8Array(publicKey));
  }

  /** Compressed (33-byte) public key of a secp256k1 private key. */
  static fromPrivateKey(privateKey: Uint8Array): PublicKey {
    return new PublicKey(secp256k1.getPublicKey(privateKey, true));
  }

  public toBase64(): string {
    return uint8ArrayToBase64(this.key);
  }

  /** Ethereum-style address: keccak256 of the uncompressed key (without its 0x04 prefix), last 20 bytes. */
  public toAddress(): Address {
    const point = this.key.length === 64 ? Uint8Array.of(4, ...this.key) : this.key;
    const uncompressed = secp256k1.ProjectivePoint.fromHex(point).toRawBytes(false).subarray(1);
    return Address.fromHex(uint8ArrayToHex(keccak_256(uncompressed).subarray(-20)));
  }
}
