import type { PublicKeyLike } from '../core/public-key.js';
import type { Signer } from '../core/transaction.js';

/** A legacy web3.js `Transaction`. */
export type LegacyTransaction = {
  feePayer?: PublicKeyLike;
  recentBlockhash?: string;
  serialize(config?: { requireAllSignatures?: boolean; verifySignatures?: boolean }): Uint8Array;
  partialSign(...signers: Signer[]): void;
};

/** A `VersionedTransaction`, from web3.js or from this package. */
export type VersionedTransactionLike = {
  readonly version: 'legacy' | 0 | 1;
  serialize(): Uint8Array;
  sign(signers: Signer[]): void;
};

export type AnyTransaction = LegacyTransaction | VersionedTransactionLike;

export const isVersioned = (transaction: AnyTransaction): transaction is VersionedTransactionLike =>
  'version' in transaction;

export const serializeUnsigned = (transaction: AnyTransaction): Uint8Array =>
  isVersioned(transaction)
    ? transaction.serialize()
    : new Uint8Array(transaction.serialize({ requireAllSignatures: false, verifySignatures: false }));

const isSameClass = <T extends object>(value: unknown, original: T): value is T =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.getPrototypeOf(original);

/** Decodes signed bytes with the class of `original`, so callers get back the kind of transaction they passed. */
export function decodeLike<T extends AnyTransaction>(original: T, bytes: Uint8Array): T {
  const parser: unknown = Reflect.get(original.constructor, isVersioned(original) ? 'deserialize' : 'from');
  const decoded: unknown =
    typeof parser === 'function' ? Reflect.apply(parser, original.constructor, [bytes]) : undefined;
  if (!isSameClass(decoded, original)) throw new Error('Unsupported transaction type');
  return decoded;
}
