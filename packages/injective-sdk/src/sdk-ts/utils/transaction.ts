import { secp256k1 } from '@noble/curves/secp256k1';
import { type Hex, type TypedDataDefinition, hashTypedData } from 'viem';
import { hexToUint8Array, uint8ArrayToHex } from './encoding.js';

/**
 * Compressed (33-byte, 0x-prefixed hex) public key that produced the 65-byte `r || s || v` `signature` over the
 * EIP-712 `data`. Same result as upstream's viem `recoverPublicKey`, without bundling viem's own secp256k1.
 */
export const recoverTypedSignaturePubKey = async (data: TypedDataDefinition, signature: Hex): Promise<string> => {
  const bytes = hexToUint8Array(signature);
  const v = bytes[64];

  if (bytes.length !== 65 || v === undefined) {
    throw new Error(`Invalid signature length: ${bytes.length}`);
  }

  const recovery = v === 0 || v === 1 ? v : v - 27;

  if (recovery !== 0 && recovery !== 1) {
    throw new Error(`Invalid signature recovery value: ${v}`);
  }

  const publicKey = secp256k1.Signature.fromCompact(bytes.subarray(0, 64))
    .addRecoveryBit(recovery)
    .recoverPublicKey(hexToUint8Array(hashTypedData(data)));

  return `0x${uint8ArrayToHex(publicKey.toRawBytes(true))}`;
};
