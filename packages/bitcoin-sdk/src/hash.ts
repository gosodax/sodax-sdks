import { schnorr } from '@noble/curves/secp256k1';
import { ripemd160 } from '@noble/hashes/ripemd160';
import { sha256 } from '@noble/hashes/sha2';
import { Buffer } from 'buffer';

export const hash160 = (data: Uint8Array): Buffer => Buffer.from(ripemd160(sha256(data)));

export const hash256 = (data: Uint8Array): Buffer => Buffer.from(sha256(sha256(data)));

export const taggedHash = (tag: string, data: Uint8Array): Buffer => Buffer.from(schnorr.utils.taggedHash(tag, data));
