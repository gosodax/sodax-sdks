import { Buffer } from 'buffer';
import {
  type AccountMeta,
  type PublicKey,
  SystemProgram,
  TOKEN_PROGRAM_ID,
  TransactionInstruction,
} from '@sodax/solana-sdk';
import { AssetManagerPDA, ConnectionConfigPDA } from './pda/pda.js';

// Anchor encodes a call as this 8-byte tag followed by the Borsh-encoded arguments.
const TRANSFER_TAG = [163, 52, 200, 231, 140, 3, 69, 186];
const SEND_MESSAGE_TAG = [57, 40, 34, 178, 189, 10, 65, 26];

function encodeUint(value: bigint, size: 8 | 16): Buffer {
  if (value < 0n || value >= 1n << BigInt(size * 8)) throw new RangeError(`${value} does not fit in ${size} bytes`);
  return Buffer.from(value.toString(16).padStart(size * 2, '0'), 'hex').reverse();
}

function encodeBytes(bytes: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([length, bytes]);
}

const readonly = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const writable = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });
const payer = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: true, isWritable: true });

type TransferParams = {
  assetManager: PublicKey;
  connection: PublicKey;
  signer: PublicKey;
  amount: bigint;
  to: Uint8Array;
  data: Uint8Array;
  /** Left out for native SOL. */
  token?: { mint: PublicKey; programId: PublicKey; signerAccount: PublicKey };
};

/** The asset manager's `transfer`: moves the signer's SOL or tokens into the vault and messages the hub. */
export function transferInstruction(params: TransferParams): TransactionInstruction {
  const { assetManager, connection, signer, token } = params;
  // Anchor marks an optional account as absent by passing the program's own address.
  const absent = readonly(assetManager);
  return new TransactionInstruction({
    programId: assetManager,
    keys: [
      payer(signer),
      readonly(SystemProgram.programId),
      writable(AssetManagerPDA.config(assetManager).pda),
      token ? absent : writable(AssetManagerPDA.vault_native(assetManager).pda),
      token ? writable(AssetManagerPDA.vault_token(assetManager, token.mint).pda) : absent,
      token ? writable(token.signerAccount) : absent,
      readonly(AssetManagerPDA.authority(assetManager).pda),
      token ? readonly(token.mint) : absent,
      readonly(connection),
      readonly(token?.programId ?? TOKEN_PROGRAM_ID),
      writable(ConnectionConfigPDA.config(connection).pda),
    ],
    data: Buffer.concat([
      Buffer.from(TRANSFER_TAG),
      encodeUint(params.amount, 8),
      encodeBytes(params.to),
      encodeBytes(params.data),
    ]),
  });
}

type SendMessageParams = {
  connection: PublicKey;
  signer: PublicKey;
  dstChainId: bigint;
  dstAddress: Uint8Array;
  payload: Uint8Array;
};

/** The connection program's `send_message`: sends `payload` to a contract on another chain. */
export function sendMessageInstruction(params: SendMessageParams): TransactionInstruction {
  const { connection, signer } = params;
  return new TransactionInstruction({
    programId: connection,
    keys: [
      payer(signer),
      readonly(connection), // No calling program
      readonly(SystemProgram.programId),
      writable(ConnectionConfigPDA.config(connection).pda),
    ],
    data: Buffer.concat([
      Buffer.from(SEND_MESSAGE_TAG),
      encodeUint(params.dstChainId, 16),
      encodeBytes(params.dstAddress),
      encodeBytes(params.payload),
    ]),
  });
}
