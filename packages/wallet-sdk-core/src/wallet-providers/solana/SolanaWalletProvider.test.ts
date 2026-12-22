import type { SolanaRawTransactionInstruction } from '@sodax/types';
import type { SignerWalletAdapterProps } from '@solana/wallet-adapter-base';
import {
  type Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { SolanaWalletProvider } from './SolanaWalletProvider.js';
import type { BrowserExtensionSolanaWalletConfig, SolanaWalletDefaults } from './types.js';

const ENDPOINT = 'https://api.mainnet-beta.solana.com';
const BLOCKHASH = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi';
const RAW_TX = new Uint8Array([1, 2, 3]);
const keypair = Keypair.fromSeed(new Uint8Array(32).fill(7));
const owner = keypair.publicKey.toBase58();

/** Stands in for a browser wallet. Tells transactions apart by `version`, as Solana's wallet adapters do. */
const signWithExtension: SignerWalletAdapterProps['signTransaction'] = async transaction => {
  if ('version' in transaction) transaction.sign([keypair]);
  return transaction;
};

function stubNetwork(provider: SolanaWalletProvider) {
  const latest = { blockhash: BLOCKHASH, lastValidBlockHeight: 1000 };
  const confirmed = { value: { err: null }, context: { slot: 1 } };
  return {
    provider,
    getLatestBlockhash: vi.spyOn(provider.connection, 'getLatestBlockhash').mockResolvedValue(latest),
    sendRawTransaction: vi.spyOn(provider.connection, 'sendRawTransaction').mockResolvedValue('sig-123'),
    confirmTransaction: vi.spyOn(provider.connection, 'confirmTransaction').mockResolvedValue(confirmed),
  };
}

const withKeypair = (defaults?: SolanaWalletDefaults) =>
  stubNetwork(new SolanaWalletProvider({ privateKey: keypair.secretKey, endpoint: ENDPOINT, defaults }));

const withWallet = (wallet: BrowserExtensionSolanaWalletConfig['wallet']) =>
  stubNetwork(new SolanaWalletProvider({ wallet, endpoint: ENDPOINT }));

/** A web3.js transaction, as an app that has web3.js would build it. */
const unsignedTransaction = () =>
  new VersionedTransaction(
    new TransactionMessage({
      payerKey: keypair.publicKey,
      recentBlockhash: BLOCKHASH,
      instructions: [
        SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: PublicKey.default, lamports: 5 }),
      ],
    }).compileToV0Message(),
  );

const signedBytes = () => {
  const transaction = unsignedTransaction();
  transaction.sign([keypair]);
  return transaction.serialize();
};

const rawInstruction: SolanaRawTransactionInstruction = {
  keys: [
    { pubkey: owner, isSigner: true, isWritable: true },
    { pubkey: PublicKey.default.toBase58(), isSigner: false, isWritable: true },
  ],
  programId: SystemProgram.programId.toBase58(),
  data: SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: PublicKey.default, lamports: 5 }).data,
};

describe('SolanaWalletProvider', () => {
  describe('constructor', () => {
    it("resolves Connection config: defaults.connectionConfig > connectionCommitment > 'confirmed'", () => {
      const commitment = (defaults?: SolanaWalletDefaults) => withKeypair(defaults).provider.connection.commitment;

      expect(commitment()).toBe('confirmed');
      expect(commitment({ connectionCommitment: 'processed' })).toBe('processed');
      expect(commitment({ connectionCommitment: 'processed', connectionConfig: { commitment: 'finalized' } })).toBe(
        'finalized',
      );
      expect(withKeypair().provider.connection.rpcEndpoint).toBe(ENDPOINT);
    });

    it('rejects a web3.js Keypair passed as the wallet, and a private key that does not match its public key', () => {
      const mismatched = keypair.secretKey.fill(0, 32);
      const keypairAsWallet = {
        publicKey: keypair.publicKey,
        secretKey: keypair.secretKey,
        signTransaction: undefined,
      };

      expect(() => withWallet(keypairAsWallet)).toThrow('Invalid wallet configuration');
      expect(() => new SolanaWalletProvider({ privateKey: mismatched, endpoint: ENDPOINT })).toThrow(
        'provided secretKey is invalid',
      );
    });

    it('has a connection that web3.js code accepts', () => {
      const connection: Connection = withKeypair().provider.connection;
      expect(connection.getSlot).toBeTypeOf('function');
    });
  });

  it('shallow-merges per-call send options over defaults.sendOptions, passing {} when neither is set', async () => {
    const plain = withKeypair();
    await plain.provider.sendTransaction(RAW_TX);
    expect(plain.sendRawTransaction).toHaveBeenCalledWith(RAW_TX, {});

    const { provider, sendRawTransaction } = withKeypair({ sendOptions: { skipPreflight: true, maxRetries: 5 } });
    await provider.sendTransaction(RAW_TX);
    await provider.sendTransaction(RAW_TX, { skipPreflight: false });
    expect(sendRawTransaction).toHaveBeenNthCalledWith(1, RAW_TX, { skipPreflight: true, maxRetries: 5 });
    expect(sendRawTransaction).toHaveBeenNthCalledWith(2, RAW_TX, { skipPreflight: false, maxRetries: 5 });
  });

  it("resolves commitment: explicit arg > defaults.confirmCommitment > 'finalized'", async () => {
    const strategy = { signature: 'sig-1', blockhash: BLOCKHASH, lastValidBlockHeight: 1000 };
    const plain = withKeypair();
    await plain.provider.waitForConfirmation('sig-1');
    expect(plain.confirmTransaction).toHaveBeenCalledWith(strategy, 'finalized');

    const { provider, confirmTransaction } = withKeypair({ confirmCommitment: 'confirmed' });
    await provider.waitForConfirmation('sig-1');
    await provider.waitForConfirmation('sig-1', 'processed');
    expect(confirmTransaction).toHaveBeenNthCalledWith(1, strategy, 'confirmed');
    expect(confirmTransaction).toHaveBeenNthCalledWith(2, strategy, 'processed');
  });

  it('sendTransactionWithConfirmation returns the signature, or throws when the transaction failed', async () => {
    const { provider, confirmTransaction } = withKeypair();
    expect(await provider.sendTransactionWithConfirmation(RAW_TX)).toBe('sig-123');

    const err = { InstructionError: [0, { Custom: 1 }] };
    confirmTransaction.mockResolvedValue({ value: { err }, context: { slot: 1 } });
    await expect(provider.sendTransactionWithConfirmation(RAW_TX)).rejects.toThrow(
      'Transaction sig-123 failed: {"InstructionError":[0,{"Custom":1}]}',
    );
  });

  describe.each([
    ['private key', () => withKeypair()],
    ['browser wallet', () => withWallet({ publicKey: keypair.publicKey, signTransaction: signWithExtension })],
  ])('with a %s', (_, create) => {
    it('builds and signs the transaction web3.js would', async () => {
      const { provider } = create();
      expect(await provider.buildV0Txn([rawInstruction])).toEqual(signedBytes());
    });

    it("signs the app's own web3.js transaction", async () => {
      const { provider } = create();
      expect(await provider.signAndSerializeTransaction(unsignedTransaction())).toEqual(signedBytes());
    });

    it('signs and broadcasts a base64 transaction', async () => {
      const { provider, sendRawTransaction } = create();
      const data = Buffer.from(unsignedTransaction().serialize()).toString('base64');

      const signature = await provider.signAndSendTransaction({ from: owner, to: owner, value: 0n, data });

      expect(signature).toBe('sig-123');
      expect(sendRawTransaction).toHaveBeenCalledWith(signedBytes(), {});
    });

    it('derives addresses from the public key', async () => {
      const { provider } = create();
      expect(await provider.getWalletAddress()).toBe(owner);
      expect(await provider.getAssociatedTokenAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe(
        PublicKey.findProgramAddressSync(
          [
            keypair.publicKey.toBuffer(),
            new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA').toBuffer(),
            new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v').toBuffer(),
          ],
          new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
        )[0].toBase58(),
      );
    });
  });

  it('fails clearly while a browser wallet is not connected, or cannot sign', async () => {
    const disconnected = withWallet({ publicKey: null, signTransaction: undefined }).provider;
    await expect(disconnected.buildV0Txn([rawInstruction])).rejects.toThrow('Wallet public key is not initialized');
    await expect(disconnected.getWalletAddress()).rejects.toThrow('Wallet public key is not initialized');

    const watchOnly = withWallet({ publicKey: keypair.publicKey, signTransaction: undefined }).provider;
    await expect(watchOnly.buildV0Txn([rawInstruction])).rejects.toThrow('Wallet signTransaction is not initialized');
    await expect(watchOnly.signTransactionWithKeypair(unsignedTransaction())).rejects.toThrow('in adapter mode');
    await expect(withKeypair().provider.signTransactionWithAdapter(unsignedTransaction())).rejects.toThrow(
      'Wallet signTransaction is not initialized',
    );
  });
});
