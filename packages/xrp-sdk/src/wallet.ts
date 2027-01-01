import { ed25519 } from '@noble/curves/ed25519';
import { ripemd160 } from '@noble/hashes/ripemd160';
import { sha256 } from '@noble/hashes/sha2';
import { concatBytes } from '@noble/hashes/utils';
import { encodeAddress } from './address.js';
import { removeTrailingZeros } from './amount.js';
import { bytesToHex, sha512Half } from './bytes.js';
import { serializeTransaction } from './serialize.js';
import { validate } from './validate.js';

const ED25519_PREFIX = /* @__PURE__ */ Uint8Array.of(0xed);
const SIGNING_PREFIX = /* @__PURE__ */ Uint8Array.of(0x53, 0x54, 0x58, 0x00); // "STX"
const TRANSACTION_ID_PREFIX = /* @__PURE__ */ Uint8Array.of(0x54, 0x58, 0x4e, 0x00); // "TXN"

/** An ed25519 XRP Ledger account that signs locally. Byte strings are upper-case hex. */
export class Wallet {
  readonly publicKey: string;
  readonly address: string;
  /** Signs the bytes themselves, with no prefix. Holds the private key, so that no property exposes it to a log. */
  readonly sign: (message: Uint8Array) => string;

  /** @param entropy the 16 bytes a family seed encodes */
  constructor(entropy: Uint8Array) {
    const privateKey = sha512Half(entropy);
    this.sign = message => bytesToHex(ed25519.sign(message, privateKey));
    const publicKey = concatBytes(ED25519_PREFIX, ed25519.getPublicKey(privateKey));
    this.publicKey = bytesToHex(publicKey);
    this.address = encodeAddress(ripemd160(sha256(publicKey)));
  }

  /** Signs a Payment or a TrustSet, leaving out null fields. */
  signTransaction(transaction: object): { tx_blob: string; hash: string } {
    const tx: Record<string, unknown> = Object.fromEntries(
      Object.entries(transaction).filter(([, value]) => value != null),
    );
    if (tx.TransactionType === 'Payment') tx.Amount = removeTrailingZeros(tx.Amount);
    validate(tx);

    const unsigned = { ...tx, SigningPubKey: this.publicKey };
    const signature = this.sign(concatBytes(SIGNING_PREFIX, serializeTransaction(unsigned, { forSigning: true })));
    const blob = serializeTransaction({ ...unsigned, TxnSignature: signature }, { forSigning: false });
    return { tx_blob: bytesToHex(blob), hash: bytesToHex(sha512Half(concatBytes(TRANSACTION_ID_PREFIX, blob))) };
  }
}
