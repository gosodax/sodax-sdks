import { type Idl, Program } from '@coral-xyz/anchor';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, type TransactionInstruction } from '@solana/web3.js';
import { PublicKey as SlimPublicKey } from '@sodax/solana-sdk';
import { ChainKeys, spokeChainConfig } from '@sodax/types';
import BN from 'bn.js';
import { describe, expect, it } from 'vitest';
import { sendMessageInstruction, transferInstruction } from './instructions.js';
import { AssetManagerPDA, ConnectionConfigPDA } from './pda/pda.js';
import type { AssetManager } from './types/asset_manager.js';
import type { Connection } from './types/connection.js';
import { convertTransactionInstructionToRaw } from './utils/utils.js';

// The two instructions as the deployed programs' IDLs describe them, typed against the IDL types in ./types.
const transfer = {
  name: 'transfer',
  discriminator: [163, 52, 200, 231, 140, 3, 69, 186],
  accounts: [
    { name: 'signer', writable: true, signer: true },
    { name: 'systemProgram' },
    { name: 'config', writable: true },
    { name: 'nativeVaultAccount', writable: true, optional: true },
    { name: 'tokenVaultAccount', writable: true, optional: true },
    { name: 'signerTokenAccount', writable: true, optional: true },
    { name: 'authority' },
    { name: 'mint', optional: true },
    { name: 'connection' },
    { name: 'tokenProgram' },
  ],
  args: [
    { name: 'amount', type: 'u64' },
    { name: 'to', type: 'bytes' },
    { name: 'data', type: 'bytes' },
  ],
} as const;
const sendMessage = {
  name: 'sendMessage',
  discriminator: [57, 40, 34, 178, 189, 10, 65, 26],
  accounts: [
    { name: 'signer', writable: true, signer: true },
    { name: 'dapp', signer: true, optional: true },
    { name: 'systemProgram' },
    { name: 'config', writable: true },
  ],
  args: [
    { name: 'dstChainId', type: 'u128' },
    { name: 'dstAddress', type: 'bytes' },
    { name: 'payload', type: 'bytes' },
  ],
} as const;

/** The parts of an instruction that decide its bytes. */
type Shape<I> = I extends { name: string; discriminator: unknown; args: readonly { name: string; type: unknown }[] }
  ? Pick<I, 'name' | 'discriminator' | 'args'>
  : never;
transfer satisfies {
  [K in keyof Shape<typeof transfer>]: Readonly<
    Extract<Shape<AssetManager['instructions'][number]>, { name: 'transfer' }>[K]
  >;
};
sendMessage satisfies {
  [K in keyof Shape<typeof sendMessage>]: Readonly<
    Extract<Shape<Connection['instructions'][number]>, { name: 'sendMessage' }>[K]
  >;
};

const { addresses } = spokeChainConfig[ChainKeys.SOLANA_MAINNET];
const assetManager = new PublicKey(addresses.assetManager);
const connection = new PublicKey(addresses.connection);

function programFor<T extends Idl>(address: PublicKey, instruction: typeof transfer | typeof sendMessage): Program<T> {
  const metadata = { name: 'test', version: '0.1.0', spec: '0.1.0' };
  const idl: T = JSON.parse(JSON.stringify({ address: address.toBase58(), metadata, instructions: [instruction] }));
  return new Program<T>(idl, { connection: undefined as never });
}

const slim = (key: PublicKey) => new SlimPublicKey(key);
const config = { pubkey: ConnectionConfigPDA.config(connection).pda, isSigner: false, isWritable: true };
const signer = Keypair.fromSeed(new Uint8Array(32).fill(1)).publicKey;
const mint = Keypair.fromSeed(new Uint8Array(32).fill(2)).publicKey;
const signerAccount = Keypair.fromSeed(new Uint8Array(32).fill(3)).publicKey;
const bytes = (length: number) => Buffer.from(Array.from({ length }, (_, index) => (index * 37 + length) % 256));
const raw = (instruction: Parameters<typeof convertTransactionInstructionToRaw>[0]) => {
  const { data, ...rest } = convertTransactionInstructionToRaw(instruction);
  return { ...rest, data: Buffer.from(data).toString('hex') };
};

const U64_MAX = 2n ** 64n - 1n;
const U128_MAX = 2n ** 128n - 1n;

describe('transferInstruction matches Anchor', () => {
  const anchorTransfer = programFor<AssetManager>(assetManager, transfer).methods.transfer;
  const encode = async (
    amount: bigint,
    to: Buffer,
    data: Buffer,
    tokenProgram?: PublicKey,
  ): Promise<TransactionInstruction> => {
    if (!anchorTransfer) throw new Error('The IDL has no transfer');
    return anchorTransfer(new BN(amount.toString()), to, data)
      .accountsStrict({
        signer,
        systemProgram: SystemProgram.programId,
        config: AssetManagerPDA.config(assetManager).pda,
        nativeVaultAccount: tokenProgram ? null : AssetManagerPDA.vault_native(assetManager).pda,
        tokenVaultAccount: tokenProgram ? AssetManagerPDA.vault_token(assetManager, mint).pda : null,
        signerTokenAccount: tokenProgram ? signerAccount : null,
        authority: AssetManagerPDA.authority(assetManager).pda,
        mint: tokenProgram ? mint : null,
        connection,
        tokenProgram: tokenProgram ?? TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([config])
      .instruction();
  };
  const programs = { SOL: undefined, 'SPL Token': TOKEN_PROGRAM_ID, 'Token-2022': TOKEN_2022_PROGRAM_ID };

  it.each(Object.entries(programs))('%s', async (_, programId) => {
    for (const amount of [0n, 1n, 255n, 256n, 1_000_000_000n, 2n ** 53n + 1n, U64_MAX]) {
      for (const [to, data] of [
        [bytes(20), bytes(32)],
        [bytes(0), bytes(0)],
        [bytes(300), bytes(65)],
      ] as const) {
        const actual = transferInstruction({
          assetManager: slim(assetManager),
          connection: slim(connection),
          signer: slim(signer),
          amount,
          to,
          data,
          token: programId && { mint: slim(mint), programId: slim(programId), signerAccount: slim(signerAccount) },
        });
        expect(raw(actual)).toEqual(raw(await encode(amount, to, data, programId)));
      }
    }
  });

  it.each([-1n, U64_MAX + 1n])('rejects the amount %s, which Anchor cannot encode either', async amount => {
    const params = { assetManager: slim(assetManager), connection: slim(connection), signer: slim(signer) };
    expect(() => transferInstruction({ ...params, amount, to: bytes(20), data: bytes(32) })).toThrow(RangeError);
    if (amount > 0n) await expect(encode(amount, bytes(20), bytes(32))).rejects.toThrow();
  });
});

describe('sendMessageInstruction matches Anchor', () => {
  const anchorSendMessage = programFor<Connection>(connection, sendMessage).methods.sendMessage;

  it.each([0n, 1n, 146n, 2n ** 64n, U128_MAX])('to relay chain %s', async dstChainId => {
    if (!anchorSendMessage) throw new Error('The IDL has no sendMessage');
    const expected = await anchorSendMessage(new BN(dstChainId.toString()), bytes(20), bytes(32))
      .accountsStrict({ signer, dapp: null, systemProgram: SystemProgram.programId, config: config.pubkey })
      .instruction();
    const actual = sendMessageInstruction({
      connection: slim(connection),
      signer: slim(signer),
      dstChainId,
      dstAddress: bytes(20),
      payload: bytes(32),
    });
    expect(raw(actual)).toEqual(raw(expected));
  });
});
