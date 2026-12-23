import * as bitcoin from 'bitcoinjs-lib';
import {
  decodeBase58CheckAddress,
  decodeBech32Address,
  ecc,
  KeyPair,
  p2pkh,
  p2sh,
  p2tr,
  p2wpkh,
  signBip322Message,
  signEcdsaRecoverable,
  taggedHash,
} from '../src/index.js';
import { signPsbt } from './psbt.js';
import type { BitcoinLibrary } from './scenarios.js';

bitcoin.initEccLib(ecc);

export const slimLibrary: BitcoinLibrary<KeyPair> = {
  networks: bitcoin.networks,
  keyPair: (privateKey, network) => new KeyPair(privateKey, network),
  payment: ({ publicKey: pubkey, xOnlyPublicKey: internalPubkey, network }, addressType) => {
    if (addressType === 'P2PKH') return p2pkh({ pubkey, network });
    if (addressType === 'P2WPKH') return p2wpkh({ pubkey, network });
    if (addressType === 'P2SH') return p2sh({ redeem: p2wpkh({ pubkey, network }), network });
    return p2tr({ internalPubkey, network });
  },
  tapTweak: xOnly => taggedHash('TapTweak', xOnly),
  addTweak: (xOnly, tweak) => ecc.xOnlyPointAddTweak(xOnly, tweak),
  isXOnlyPoint: xOnly => ecc.isXOnlyPoint(xOnly),
  signRecoverable: signEcdsaRecoverable,
  signMessage: signBip322Message,
  signPsbt: (signer, payment) => signPsbt(bitcoin, signer, payment),
  decodeBech32: decodeBech32Address,
  decodeBase58Check: decodeBase58CheckAddress,
};
