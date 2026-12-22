import { Buffer } from 'buffer';
import {
  ComputeBudgetProgram,
  createConnection,
  createTransaction,
  deserializeTransaction,
  getAssociatedTokenAddress,
  PublicKey,
  type PublicKeyLike,
  type SolanaConnection,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TransactionInstruction,
  unpackTokenAmount,
} from '@sodax/solana-sdk';
import { keccak256 } from 'viem';
import { sendMessageInstruction, transferInstruction } from '../../entities/solana/instructions.js';
import { AssetManagerPDA } from '../../entities/solana/pda/pda.js';
import { convertTransactionInstructionToRaw, isSolanaNativeToken } from '../../entities/solana/utils/utils.js';
import type {
  DepositParams,
  EstimateGasParams,
  GetDepositParams,
  GetBalanceParams,
  GetBalancesParams,
  SendMessageParams,
  WaitForTxReceiptParams,
  WaitForTxReceiptReturnType,
} from '../../types/spoke-types.js';
import { createBalanceCollector, settleWalletBalances, type WalletBalanceMap } from './balance-utils.js';
import type { ConfigService } from '../../config/ConfigService.js';
import { sleep } from '../../utils/shared-utils.js';
import {
  getIntentRelayChainId,
  isNativeToken,
  ChainKeys,
  type SolanaAccountMeta,
  type SolanaBase58PublicKey,
  type SolanaChainKey,
  type SolanaRawTransactionInstruction,
  type SolanaRawTransactionReceipt,
  type SolanaRpcResponseAndContext,
  type SolanaSerializedTransaction,
  type SolanaTokenAmount,
  type SolanaGasEstimate,
  type TxReturnType,
  type Result,
} from '@sodax/types';

/** web3.js also types version 1, which `maxSupportedTransactionVersion: 0` makes the RPC refuse. */
const isSupportedReceipt = (tx: { version?: string | number }): tx is SolanaRawTransactionReceipt => tx.version !== 1;

export class SolanaSpokeService {
  private readonly config: ConfigService;
  public readonly connection: SolanaConnection;
  private readonly pollingIntervalMs: number;
  private readonly maxTimeoutMs: number;

  public constructor(config: ConfigService) {
    this.config = config;
    const chainConfig = config.getChainConfig(ChainKeys.SOLANA_MAINNET);
    this.connection = createConnection(chainConfig.rpcUrl, 'confirmed');
    this.pollingIntervalMs = chainConfig.pollingConfig.pollingIntervalMs;
    this.maxTimeoutMs = chainConfig.pollingConfig.maxTimeoutMs;
  }

  /** Returns the compute units consumed. */
  public async estimateGas(params: EstimateGasParams<SolanaChainKey>): Promise<SolanaGasEstimate> {
    const serializedTxBytes = Buffer.from(params.tx.data, 'base64');
    const versionedTx = deserializeTransaction(serializedTxBytes);

    const { value } = await this.connection.simulateTransaction(versionedTx);

    if (value.err) {
      throw new Error(`Failed to simulate transaction: ${JSON.stringify(value.err, null, 2)}`);
    }

    return value.unitsConsumed;
  }

  /** Deposit into the spoke chain asset manager to transfer tokens to the hub. */
  public async deposit<R extends boolean = false>(
    params: DepositParams<SolanaChainKey, R>,
  ): Promise<TxReturnType<SolanaChainKey, R>> {
    const mint = new PublicKey(params.token);
    const { addresses } = this.config.getChainConfig(params.srcChainKey);
    const assetManager = new PublicKey(addresses.assetManager);
    const walletAddress = params.srcAddress;

    const depositInstruction = transferInstruction({
      assetManager,
      connection: new PublicKey(addresses.connection),
      signer: new PublicKey(walletAddress),
      amount: params.amount,
      to: Buffer.from(params.to.slice(2), 'hex'),
      data: Buffer.from(keccak256(params.data).slice(2), 'hex'),
      token: isSolanaNativeToken(mint) ? undefined : await this.getTransferToken(mint, walletAddress),
    });

    const modifyComputeUnits = ComputeBudgetProgram.setComputeUnitLimit({
      units: 1_400_000,
    });

    const addPriorityFee = ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: 0,
    });

    const rawInstructions = [
      convertTransactionInstructionToRaw(modifyComputeUnits),
      convertTransactionInstructionToRaw(addPriorityFee),
      convertTransactionInstructionToRaw(depositInstruction),
    ];

    if (params.raw === true) {
      const unsignedTx = await this.buildV0Txn(walletAddress, rawInstructions);
      return {
        from: walletAddress,
        to: assetManager.toBase58(),
        value: params.amount,
        data: Buffer.from(unsignedTx).toString('base64'),
      } satisfies TxReturnType<SolanaChainKey, true> as TxReturnType<SolanaChainKey, R>;
    }

    const signedTx = await params.walletProvider.buildV0Txn(rawInstructions);
    return params.walletProvider.sendTransaction(signedTx) satisfies Promise<
      TxReturnType<SolanaChainKey, false>
    > as Promise<TxReturnType<SolanaChainKey, R>>;
  }

  /** The user's token account and the `tokenProgram` must match the mint's owner: SPL Token or Token-2022 (xStocks). */
  private async getTransferToken(mint: PublicKey, walletAddress: SolanaBase58PublicKey) {
    const programId = await SolanaSpokeService.getMintTokenProgramId(this.connection, mint);
    const signerAccount = getAssociatedTokenAddress(mint, new PublicKey(walletAddress), programId);
    return { mint, programId, signerAccount };
  }

  public async getDeposit(params: GetDepositParams<SolanaChainKey>): Promise<bigint> {
    const assetManagerProgramId = new PublicKey(this.config.getChainConfig(params.srcChainKey).addresses.assetManager);
    const solToken = new PublicKey(params.token);

    if (isSolanaNativeToken(new PublicKey(solToken))) {
      const vaultNative = AssetManagerPDA.vault_native(assetManagerProgramId);
      const balance = await SolanaSpokeService.getBalance(this.connection, vaultNative.pda.toBase58());
      return BigInt(balance);
    }

    const vaultToken = AssetManagerPDA.vault_token(assetManagerProgramId, new PublicKey(solToken));
    const tokenAccount = await SolanaSpokeService.getTokenAccountBalance(this.connection, vaultToken.pda.toBase58());

    return BigInt(tokenAccount.value.amount);
  }

  /** SPL mints may be legacy SPL Token or Token-2022 (different ATAs), so both candidate ATAs are read in one call. */
  public async getWalletBalance(params: GetBalanceParams<SolanaChainKey>): Promise<bigint> {
    const { srcChainKey, srcAddress, token } = params;

    if (isNativeToken(srcChainKey, token)) {
      return BigInt(await SolanaSpokeService.getBalance(this.connection, srcAddress));
    }

    const owner = new PublicKey(srcAddress);
    const mint = new PublicKey(token.address);

    const candidates = [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map(programId => ({
      programId,
      ata: getAssociatedTokenAddress(mint, owner, programId),
    }));

    const accounts = await this.connection.getMultipleAccountsInfo(candidates.map(c => c.ata));

    // Summing only valid token accounts stays correct if a stray account sits at the other candidate address.
    let balance = 0n;
    for (const [i, candidate] of candidates.entries()) {
      const info = accounts[i];
      if (!info) continue;
      try {
        balance += unpackTokenAmount(info, candidate.programId);
      } catch {
        // Not a token account for this program — ignore it.
      }
    }
    return balance;
  }

  public async getWalletBalances(params: GetBalancesParams<SolanaChainKey>): Promise<WalletBalanceMap> {
    const { srcChainKey, srcAddress, tokens } = params;
    const collector = createBalanceCollector({ logger: this.config.logger, chainKey: srcChainKey });
    await settleWalletBalances(collector, tokens, token => this.getWalletBalance({ srcChainKey, srcAddress, token }));
    return collector.finish();
  }

  public async sendMessage<Raw extends boolean>(
    params: SendMessageParams<SolanaChainKey, Raw>,
  ): Promise<TxReturnType<SolanaChainKey, Raw>> {
    const dstRelayChainId = getIntentRelayChainId(params.dstChainKey);
    const { addresses } = this.config.getChainConfig(params.srcChainKey);
    const connection = new PublicKey(addresses.connection);
    const walletAddress = params.srcAddress;

    const messageInstruction = sendMessageInstruction({
      connection,
      signer: new PublicKey(walletAddress),
      dstChainId: BigInt(dstRelayChainId),
      dstAddress: Buffer.from(params.dstAddress.slice(2), 'hex'),
      payload: Buffer.from(keccak256(params.payload).slice(2), 'hex'),
    });

    const modifyComputeUnits = ComputeBudgetProgram.setComputeUnitLimit({
      units: 1000000,
    });

    const addPriorityFee = ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: 0,
    });

    const rawInstructions = [
      convertTransactionInstructionToRaw(modifyComputeUnits),
      convertTransactionInstructionToRaw(addPriorityFee),
      convertTransactionInstructionToRaw(messageInstruction),
    ];

    if (params.raw === true) {
      const unsignedTx = await this.buildV0Txn(walletAddress, rawInstructions);
      return {
        from: walletAddress,
        to: connection.toBase58(),
        value: 0n,
        data: Buffer.from(unsignedTx).toString('base64'),
      } satisfies TxReturnType<SolanaChainKey, true> as TxReturnType<SolanaChainKey, Raw>;
    }

    const signedTx = await params.walletProvider.buildV0Txn(rawInstructions);
    return params.walletProvider.sendTransaction(signedTx) satisfies Promise<
      TxReturnType<SolanaChainKey, false>
    > as Promise<TxReturnType<SolanaChainKey, Raw>>;
  }

  // Unsigned serialized v0 tx for raw-mode callers; the non-raw path uses walletProvider.buildV0Txn(...), which signs.
  public async buildV0Txn(
    from: SolanaBase58PublicKey,
    rawInstructions: SolanaRawTransactionInstruction[],
  ): Promise<SolanaSerializedTransaction> {
    const { blockhash } = await this.connection.getLatestBlockhash();
    const transaction = createTransaction({
      payerKey: new PublicKey(from),
      recentBlockhash: blockhash,
      instructions: SolanaSpokeService.buildTransactionInstruction(rawInstructions),
    });
    return transaction.serialize();
  }

  public async waitForTransactionReceipt(
    params: WaitForTxReceiptParams<SolanaChainKey>,
  ): Promise<Result<WaitForTxReceiptReturnType<SolanaChainKey>>> {
    const { txHash, pollingIntervalMs = this.pollingIntervalMs, maxTimeoutMs = this.maxTimeoutMs } = params;
    const deadline = Date.now() + maxTimeoutMs;

    while (Date.now() < deadline) {
      try {
        const tx = await this.connection.getTransaction(txHash, {
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 0,
        });
        if (tx && isSupportedReceipt(tx)) {
          if (tx.meta?.err) {
            return { ok: true, value: { status: 'failure', error: new Error(JSON.stringify(tx.meta.err)) } };
          }
          return { ok: true, value: { status: 'success', receipt: tx } };
        }
      } catch {
        // ignore transient RPC errors and keep polling
      }
      await sleep(pollingIntervalMs);
    }

    return {
      ok: true,
      value: {
        status: 'timeout',
        error: new Error(`Timed out after ${maxTimeoutMs}ms waiting for confirmation for ${txHash}`),
      },
    };
  }

  public static async getBalance(connection: SolanaConnection, publicKey: SolanaBase58PublicKey): Promise<number> {
    return await connection.getBalance(new PublicKey(publicKey));
  }

  public static async getTokenAccountBalance(
    connection: SolanaConnection,
    publicKey: SolanaBase58PublicKey,
  ): Promise<SolanaRpcResponseAndContext<SolanaTokenAmount>> {
    return await connection.getTokenAccountBalance(new PublicKey(publicKey));
  }

  /** Legacy SPL Token vs Token-2022; falls back to legacy SPL Token when the mint account can't be read. */
  public static async getMintTokenProgramId(connection: SolanaConnection, mint: PublicKeyLike): Promise<PublicKey> {
    const mintAccountInfo = await connection.getAccountInfo(new PublicKey(mint));
    return mintAccountInfo?.owner.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  }

  public static async getAssociatedTokenAddress(
    mint: SolanaBase58PublicKey,
    walletAddress: SolanaBase58PublicKey,
    tokenProgramId: PublicKeyLike = TOKEN_PROGRAM_ID,
  ): Promise<SolanaBase58PublicKey> {
    return getAssociatedTokenAddress(new PublicKey(mint), new PublicKey(walletAddress), tokenProgramId).toBase58();
  }

  public static buildTransactionInstruction(
    rawInstructions: SolanaRawTransactionInstruction[],
  ): TransactionInstruction[] {
    return rawInstructions.map(
      rawInstruction =>
        new TransactionInstruction({
          keys: rawInstruction.keys.map((key: SolanaAccountMeta) => ({
            pubkey: new PublicKey(key.pubkey),
            isSigner: key.isSigner,
            isWritable: key.isWritable,
          })),
          programId: new PublicKey(rawInstruction.programId),
          data: Buffer.from(rawInstruction.data),
        }),
    );
  }
}
