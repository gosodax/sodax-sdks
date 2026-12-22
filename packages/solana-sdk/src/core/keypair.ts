import { getPublicKey } from '@noble/ed25519';
import { PublicKey } from './public-key.js';
import type { Signer } from './transaction.js';

const SECRET_KEY_LENGTH = 64;
const SEED_LENGTH = 32;

export class Keypair implements Signer {
  readonly #secretKey: Uint8Array;

  private constructor(secretKey: Uint8Array) {
    this.#secretKey = secretKey;
  }

  static fromSecretKey(secretKey: Uint8Array): Keypair {
    if (secretKey.byteLength !== SECRET_KEY_LENGTH) throw new Error('bad secret key size');
    const publicKey = getPublicKey(secretKey.slice(0, SEED_LENGTH));
    if (publicKey.some((byte, index) => byte !== secretKey[SEED_LENGTH + index])) {
      throw new Error('provided secretKey is invalid');
    }
    return new Keypair(secretKey);
  }

  get publicKey(): PublicKey {
    return new PublicKey(this.#secretKey.slice(SEED_LENGTH));
  }

  get secretKey(): Uint8Array {
    return this.#secretKey.slice();
  }
}
