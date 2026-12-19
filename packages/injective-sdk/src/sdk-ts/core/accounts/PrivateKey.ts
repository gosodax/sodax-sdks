import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import type { Address } from './Address.js';
import { PublicKey } from './PublicKey.js';
import { hexToUint8Array } from '../../utils/encoding.js';

const DEFAULT_DERIVATION_PATH = "m/44'/60'/0'/0/0";

/**
 * A secp256k1 private key with Injective (Ethereum-style) addressing.
 * Upstream wraps an `ethers` Wallet; the same derivation and RFC 6979 signing are done here with noble/scure.
 */
export class PrivateKey {
  private readonly key: Uint8Array;

  private constructor(key: Uint8Array) {
    if (!secp256k1.utils.isValidPrivateKey(key)) {
      throw new Error('Invalid private key');
    }
    this.key = key;
  }

  static fromMnemonic(words: string, path: string = DEFAULT_DERIVATION_PATH): PrivateKey {
    if (!validateMnemonic(words, wordlist)) {
      throw new Error('Invalid mnemonic');
    }
    const { privateKey } = HDKey.fromMasterSeed(mnemonicToSeedSync(words)).derive(path);
    if (!privateKey) {
      throw new Error(`Cannot derive a private key at ${path}`);
    }
    return new PrivateKey(privateKey);
  }

  /** @param privateKey - 32-byte hex, with or without `0x`. */
  static fromPrivateKey(privateKey: string): PrivateKey {
    const key = hexToUint8Array(privateKey);
    if (key.length !== 32) {
      throw new Error('Invalid private key length');
    }
    return new PrivateKey(key);
  }

  toPublicKey(): PublicKey {
    return PublicKey.fromPrivateKey(this.key);
  }

  toAddress(): Address {
    return this.toPublicKey().toAddress();
  }

  toBech32(): string {
    return this.toAddress().toBech32();
  }

  /** Signs keccak256(messageBytes) and returns the 64-byte `r || s` signature (low-s). */
  sign(messageBytes: Uint8Array): Uint8Array {
    return secp256k1.sign(keccak_256(messageBytes), this.key).toCompactRawBytes();
  }
}
