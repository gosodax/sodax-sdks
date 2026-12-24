import { Buffer } from 'buffer';
import { PublicKey, type PublicKeyLike } from '@sodax/solana-sdk';
import type { Hex } from 'viem';
import { ChainKeys, spokeChainConfig, type SolanaRawTransactionInstruction } from '@sodax/types';
import type { AnchorProvider, Program } from '@coral-xyz/anchor';
import type { AssetManager } from '../types/asset_manager.js';
import type { Connection as ConnectionContract } from '../types/connection.js';

// The helpers below load Anchor on their first call. The SDK's own flows don't use them.
const loadAnchor = () => import('@sodax/solana-sdk/anchor');

export async function getProvider(base58PublicKey: string, rpcUrl: string): Promise<AnchorProvider> {
  const { AnchorProvider, Connection, PublicKey } = await loadAnchor();
  const wallet = {
    publicKey: new PublicKey(base58PublicKey),
    signTransaction: () => Promise.reject(),
    signAllTransactions: () => Promise.reject(),
  };
  const connection = new Connection(rpcUrl);
  return new AnchorProvider(connection, wallet, { commitment: 'confirmed' });
}

export async function getAssetManagerIdl(assetManager: string, provider: AnchorProvider) {
  try {
    const { Program, PublicKey } = await loadAnchor();
    const idl = await Program.fetchIdl(new PublicKey(assetManager), provider);

    if (!idl) {
      throw new Error('asset manager idl not available');
    }

    return idl;
  } catch (err) {
    console.error('Failed to fetch Program IDl:', err);
    throw err;
  }
}

export async function getConnectionIdl(connection: string, provider: AnchorProvider) {
  try {
    const { Program, PublicKey } = await loadAnchor();
    const idl = await Program.fetchIdl(new PublicKey(connection), provider);

    if (!idl) {
      throw new Error('asset manager idl not available');
    }

    return idl;
  } catch (err) {
    console.log('Failed to fetch Program IDl:', err);
    throw err;
  }
}

export async function getAssetManagerProgram(
  base58PublicKey: string,
  rpcUrl: string,
  assetManager: string,
): Promise<Program<AssetManager>> {
  const provider = await getProvider(base58PublicKey, rpcUrl);
  const idl = await getAssetManagerIdl(assetManager, provider);

  const { Program } = await loadAnchor();

  return new Program(idl, provider) as unknown as Program<AssetManager>;
}

export async function getConnectionProgram(
  base58PublicKey: string,
  rpcUrl: string,
  connection: string,
): Promise<Program<ConnectionContract>> {
  const provider = await getProvider(base58PublicKey, rpcUrl);
  const idl = await getConnectionIdl(connection, provider);

  const { Program } = await loadAnchor();

  return new Program(idl, provider) as unknown as Program<ConnectionContract>;
}

export function getSolanaAddressBytes(address: PublicKeyLike): Hex {
  return `0x${Buffer.from(address.toBytes()).toString('hex')}` as Hex;
}

export function hexToSolanaAddress(hex: Hex): PublicKey {
  const hexWithoutPrefix = hex.startsWith('0x') ? hex.slice(2) : hex;
  return new PublicKey(Buffer.from(hexWithoutPrefix, 'hex'));
}

export function isSolanaNativeToken(address: PublicKeyLike): boolean {
  return address.toBase58() === spokeChainConfig[ChainKeys.SOLANA_MAINNET].nativeToken;
}

type Instruction = {
  keys: { pubkey: PublicKeyLike; isSigner: boolean; isWritable: boolean }[];
  programId: PublicKeyLike;
  data: Uint8Array;
};

export function convertTransactionInstructionToRaw(instruction: Instruction): SolanaRawTransactionInstruction {
  return {
    keys: instruction.keys.map(key => ({
      pubkey: key.pubkey.toBase58(),
      isSigner: key.isSigner,
      isWritable: key.isWritable,
    })),
    programId: instruction.programId.toBase58(),
    data: instruction.data,
  };
}
