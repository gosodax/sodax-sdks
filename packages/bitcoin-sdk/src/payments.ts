import type { Payment } from 'bitcoinjs-lib';
import type { Network } from 'bitcoinjs-lib/src/networks.js';
import { Buffer } from 'buffer';
import { encodeBase58CheckAddress, encodeBech32Address } from './address.js';
import { ecc } from './ecc.js';
import { hash160, taggedHash } from './hash.js';

type OutputPayment = Payment & { address: string; output: Buffer };

const OP_0 = 0x00;
const OP_1 = 0x51;
const OP_DUP = 0x76;
const OP_EQUAL = 0x87;
const OP_EQUALVERIFY = 0x88;
const OP_HASH160 = 0xa9;
const OP_CHECKSIG = 0xac;
const COMPRESSED_KEY_LENGTH = 33;
const TAPSCRIPT_LEAF_VERSION = 0xc0;

const push = (data: Uint8Array): number[] => [data.length, ...data];

export function p2pkh({ pubkey, network }: { pubkey: Buffer; network: Network }): OutputPayment {
  const hash = hash160(pubkey);
  return {
    name: 'p2pkh',
    network,
    pubkey,
    hash,
    address: encodeBase58CheckAddress(network.pubKeyHash, hash),
    output: Buffer.from([OP_DUP, OP_HASH160, ...push(hash), OP_EQUALVERIFY, OP_CHECKSIG]),
  };
}

export function p2wpkh({ pubkey, network }: { pubkey: Buffer; network: Network }): OutputPayment {
  if (pubkey.length !== COMPRESSED_KEY_LENGTH) throw new TypeError('Invalid pubkey for p2wpkh');
  const hash = hash160(pubkey);
  return {
    name: 'p2wpkh',
    network,
    pubkey,
    hash,
    address: encodeBech32Address(network.bech32, 0, hash),
    output: Buffer.from([OP_0, ...push(hash)]),
  };
}

export function p2sh({ redeem, network }: { redeem: OutputPayment; network: Network }): OutputPayment {
  const hash = hash160(redeem.output);
  return {
    name: `p2sh-${redeem.name}`,
    network,
    redeem,
    hash,
    address: encodeBase58CheckAddress(network.scriptHash, hash),
    output: Buffer.from([OP_HASH160, ...push(hash), OP_EQUAL]),
  };
}

/** Key-path only: the output commits to no scripts. */
export function p2tr({ internalPubkey, network }: { internalPubkey: Buffer; network: Network }): OutputPayment {
  const tweaked = ecc.xOnlyPointAddTweak(internalPubkey, taggedHash('TapTweak', internalPubkey));
  if (!tweaked) throw new TypeError('Invalid internalPubkey for p2tr');
  const pubkey = Buffer.from(tweaked.xOnlyPubkey);
  return {
    name: 'p2tr',
    network,
    internalPubkey,
    pubkey,
    redeemVersion: TAPSCRIPT_LEAF_VERSION,
    address: encodeBech32Address(network.bech32, 1, pubkey),
    output: Buffer.from([OP_1, ...push(pubkey)]),
  };
}
