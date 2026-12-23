import type { BtcAddressType } from '@sodax/types';
import { Buffer } from 'buffer';
import { signEcdsaRecoverable } from './ecc.js';
import { hash256, taggedHash } from './hash.js';
import type { KeyPair } from './key-pair.js';
import { p2sh, p2tr, p2wpkh } from './payments.js';

const LEGACY_MESSAGE_PREFIX = /* @__PURE__ */ Buffer.from('\x18Bitcoin Signed Message:\n');
// 27, plus 4 for a compressed public key.
const LEGACY_HEADER = 31;

const OP_0 = 0x00;
const OP_RETURN = 0x6a;
const SIGHASH_ALL = 0x01;

function encodeVarInt(value: number): Buffer {
  if (value < 0xfd) return Buffer.from([value]);
  const encoded = Buffer.alloc(value <= 0xffff ? 3 : 5);
  if (value <= 0xffff) encoded.writeUInt16LE(value, encoded.writeUInt8(0xfd));
  else encoded.writeUInt32LE(value, encoded.writeUInt8(0xfe));
  return encoded;
}

/** The `signmessage` format of Bitcoin Core, which BIP-322 keeps for P2PKH addresses. */
function signLegacyMessage(keyPair: KeyPair, message: Buffer): string {
  const digest = hash256(Buffer.concat([LEGACY_MESSAGE_PREFIX, encodeVarInt(message.length), message]));
  const { signature, recovery } = signEcdsaRecoverable(digest, keyPair.privateKey);
  return Buffer.from([LEGACY_HEADER + recovery, ...signature]).toString('base64');
}

function toSignInput(keyPair: KeyPair, addressType: Exclude<BtcAddressType, 'P2PKH'>) {
  const { publicKey, xOnlyPublicKey, network } = keyPair;
  const segwit = p2wpkh({ pubkey: publicKey, network }).output;
  switch (addressType) {
    case 'P2WPKH':
      return { challenge: segwit, script: segwit, signer: keyPair };
    case 'P2SH': {
      const challenge = p2sh({ redeem: p2wpkh({ pubkey: publicKey, network }), network }).output;
      return { challenge, script: segwit, redeemScript: segwit, signer: keyPair };
    }
    case 'P2TR': {
      const challenge = p2tr({ internalPubkey: xOnlyPublicKey, network }).output;
      const signer = keyPair.tweak(taggedHash('TapTweak', xOnlyPublicKey));
      return { challenge, script: challenge, tapInternalKey: xOnlyPublicKey, sighashType: SIGHASH_ALL, signer };
    }
  }
}

/** Signs `message` for the address of `keyPair`: a base64 BIP-322 "simple" signature, or a legacy one for P2PKH. */
export async function signBip322Message(
  keyPair: KeyPair,
  addressType: BtcAddressType,
  message: string,
): Promise<string> {
  if (addressType === 'P2PKH') return signLegacyMessage(keyPair, Buffer.from(message));

  const { Psbt, Transaction } = await import('bitcoinjs-lib');
  const { challenge, script, signer, ...input } = toSignInput(keyPair, addressType);
  const messageHash = taggedHash('BIP0322-signed-message', Buffer.from(message));

  const toSpend = new Transaction();
  toSpend.version = 0;
  toSpend.addInput(Buffer.alloc(32), 0xffffffff, 0, Buffer.from([OP_0, messageHash.length, ...messageHash]));
  toSpend.addOutput(challenge, 0);

  const toSign = new Psbt();
  toSign.setVersion(0);
  toSign.setLocktime(0);
  toSign.addInput({ ...input, hash: toSpend.getId(), index: 0, sequence: 0, witnessUtxo: { script, value: 0 } });
  toSign.addOutput({ script: Buffer.from([OP_RETURN]), value: 0 });
  toSign.signAllInputs(signer, [SIGHASH_ALL]).finalizeAllInputs();

  const witness = toSign.data.inputs[0]?.finalScriptWitness;
  if (!witness) throw new Error('Cannot encode empty witness stack.');
  return witness.toString('base64');
}
