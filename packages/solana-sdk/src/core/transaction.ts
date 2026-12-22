import { sign } from '@noble/ed25519';
import { assertLength, ByteReader, concatBytes, encodeLength } from './bytes.js';
import type { VersionedTransaction as Web3VersionedTransaction } from '@solana/web3.js';
import type { SolanaVersionedTransaction } from '../web3-types.js';
import {
  deserializeMessage,
  TransactionMessage,
  type TransactionMessageArgs,
  type VersionedMessage,
} from './message.js';
import type { PublicKeyLike } from './public-key.js';

const SIGNATURE_LENGTH = 64;
const TRANSACTION_BUFFER_SIZE = 2048;

/** A key pair that can sign; `secretKey` is the 64-byte seed-and-public-key form. */
export interface Signer {
  publicKey: PublicKeyLike;
  secretKey: Uint8Array;
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const signerIndex = ({ staticAccountKeys, header }: VersionedMessage, publicKey: PublicKeyLike): number =>
  staticAccountKeys.slice(0, header.numRequiredSignatures).findIndex(key => key.equals(publicKey));

export class VersionedTransaction {
  signatures: Uint8Array[];
  message: VersionedMessage;

  constructor(message: VersionedMessage, signatures?: Uint8Array[]) {
    const { numRequiredSignatures } = message.header;
    assert(
      signatures === undefined || signatures.length === numRequiredSignatures,
      'Expected signatures length to be equal to the number of required signatures',
    );
    this.signatures =
      signatures ?? Array.from({ length: numRequiredSignatures }, () => new Uint8Array(SIGNATURE_LENGTH));
    this.message = message;
  }

  get version(): 'legacy' | 0 {
    return this.message.version;
  }

  serialize(): Uint8Array {
    const signatures = this.signatures.map(signature => assertLength(signature, SIGNATURE_LENGTH, 'signature'));
    return concatBytes(
      [encodeLength(signatures.length), ...signatures, this.message.serialize()],
      TRANSACTION_BUFFER_SIZE,
    );
  }

  static deserialize(bytes: Uint8Array): VersionedTransaction {
    const reader = new ByteReader(bytes);
    const signatures = reader.list(() => reader.take(SIGNATURE_LENGTH));
    return new VersionedTransaction(deserializeMessage(reader.rest()), signatures);
  }

  sign(signers: Signer[]): void {
    const messageBytes = this.message.serialize();
    for (const { publicKey, secretKey } of signers) {
      const index = signerIndex(this.message, publicKey);
      assert(index >= 0, `Cannot sign with non signer key ${publicKey.toBase58()}`);
      this.signatures[index] = sign(messageBytes, secretKey.slice(0, 32));
    }
  }

  addSignature(publicKey: PublicKeyLike, signature: Uint8Array): void {
    assert(signature.byteLength === SIGNATURE_LENGTH, 'Signature must be 64 bytes long');
    const index = signerIndex(this.message, publicKey);
    assert(index >= 0, `Can not add signature; \`${publicKey.toBase58()}\` is not required to sign this transaction`);
    this.signatures[index] = signature;
  }
}

const isWeb3Transaction = (transaction: object): transaction is Web3VersionedTransaction =>
  transaction instanceof VersionedTransaction;

/** The transaction as web3.js types it, which TypeScript can't tell from the class because web3.js has private members. */
function asWeb3(transaction: VersionedTransaction): SolanaVersionedTransaction {
  if (!isWeb3Transaction(transaction)) throw new TypeError('Unexpected Solana transaction');
  return transaction;
}

/** Compiles an unsigned v0 transaction. */
export const createTransaction = (args: TransactionMessageArgs): SolanaVersionedTransaction =>
  asWeb3(new VersionedTransaction(new TransactionMessage(args).compileToV0Message()));

export const deserializeTransaction = (bytes: Uint8Array): SolanaVersionedTransaction =>
  asWeb3(VersionedTransaction.deserialize(bytes));
