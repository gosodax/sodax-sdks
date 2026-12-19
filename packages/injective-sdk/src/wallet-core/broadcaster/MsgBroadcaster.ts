import {
  GeneralException,
  type InjectiveException,
  TransactionException,
  WalletException,
  isThrownException,
} from '../../exceptions/index.js';
import { Network, type NetworkEndpoints, getNetworkEndpoints } from '../../networks/index.js';
import type { TxRaw } from '../../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import { type AuthBaseAccount, ChainGrpcAuthApi } from '../../sdk-ts/client/chain/ChainGrpcAuthApi.js';
import { ChainGrpcTendermintApi } from '../../sdk-ts/client/chain/ChainGrpcTendermintApi.js';
import { IndexerGrpcWeb3GwApi } from '../../sdk-ts/client/indexer/IndexerGrpcWeb3GwApi.js';
import { PublicKey } from '../../sdk-ts/core/accounts/PublicKey.js';
import { type TxResponse, TxGrpcApi } from '../../sdk-ts/core/tx/api/TxGrpcApi.js';
import {
  type CreateTransactionWithSignersArgs,
  createTransactionWithSigners,
  createTxRawFromSigResponse,
} from '../../sdk-ts/core/tx/tx.js';
import { getEthereumSignerAddress, getInjectiveSignerAddress } from '../../sdk-ts/utils/address.js';
import { hexToUint8Array, uint8ArrayToBase64 } from '../../sdk-ts/utils/encoding.js';
import { getGasOptionsBasedOnMessage } from '../../sdk-ts/utils/msgs.js';
import { ofacList } from '../../sdk-ts/utils/ofac.js';
import { ChainId, EvmChainId } from '../../ts-types/index.js';
import {
  DEFAULT_BLOCK_TIME_IN_SECONDS,
  DEFAULT_BLOCK_TIMEOUT_HEIGHT,
  type StdFee,
  getStdFee,
} from '../../utils/fee.js';
import { Wallet, WalletDeviceType, WalletStrategyEmitterEventType } from '../../wallet-base/enums.js';
import { isCosmosWallet, isEvmBrowserWallet, resolveEip712Version } from '../../wallet-base/wallet.js';
import type { BaseWalletStrategy } from '../strategy/BaseWalletStrategy.js';
import type { MsgBroadcasterOptions, MsgBroadcasterTxOptions } from './types.js';

type TxWithAddresses = MsgBroadcasterTxOptions & { ethereumAddress: string; injectiveAddress: string };

/** Cosmos SDK `ErrMempoolIsFull`: retried up to 10 times, a second apart. */
const RETRYABLE_ERRORS: Record<string, { maxRetries: number; timeout: number }> = {
  'sdk-20': { maxRetries: 10, timeout: 1000 },
};

const ETHSECP256K1_PUB_KEY_TYPE = '/injective.crypto.v1beta1.ethsecp256k1.PubKey';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const isMainnet = (network: Network) => network === Network.Mainnet || network === Network.MainnetSentry;

const isTestnet = (network: Network) => network === Network.Testnet || network === Network.TestnetSentry;

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

/**
 * Signs messages with the wallet selected on a {@link BaseWalletStrategy} and broadcasts them with the fee paid by
 * the Injective Web3Gateway's fee payer: EIP-712 through the gateway for Ethereum wallets, DIRECT sign with the fee
 * payer as second signer for Cosmos wallets. Inclusion is confirmed by polling the chain.
 * Upstream also broadcasts without fee delegation, through Ledger, and can wait on Tendermint events.
 */
export class MsgBroadcaster {
  public options: MsgBroadcasterOptions;
  public walletStrategy: BaseWalletStrategy;
  public endpoints: NetworkEndpoints;
  public chainId: ChainId;
  public evmChainId: EvmChainId;
  public txTimeout: number;
  public simulateTx: boolean;
  public txTimeoutOnFeeDelegation: boolean;
  public gasBufferCoefficient: number;
  public httpHeaders?: Record<string, string>;

  constructor(options: MsgBroadcasterOptions) {
    const testnet = isTestnet(options.network);

    this.options = options;
    this.walletStrategy = options.walletStrategy;
    this.endpoints = options.endpoints || getNetworkEndpoints(options.network);
    this.chainId = options.chainId || (testnet ? ChainId.Testnet : ChainId.Mainnet);
    this.evmChainId = options.evmChainId || (testnet ? EvmChainId.Sepolia : EvmChainId.Mainnet);
    this.txTimeout = options.txTimeout || DEFAULT_BLOCK_TIMEOUT_HEIGHT;
    this.simulateTx = options.simulateTx ?? true;
    this.txTimeoutOnFeeDelegation = options.txTimeoutOnFeeDelegation ?? true;
    this.gasBufferCoefficient = options.gasBufferCoefficient || 1.2;
    this.httpHeaders = options.httpHeaders;
  }

  /**
   * Signs and broadcasts `msgs` with the fee paid by the Web3Gateway, then waits for inclusion.
   * @throws {GeneralException} for OFAC-listed signers.
   * @throws {TransactionException} when the chain rejects or fails the transaction.
   */
  async broadcastWithFeeDelegation(tx: MsgBroadcasterTxOptions): Promise<TxResponse> {
    const txWithAddresses: TxWithAddresses = {
      ...tx,
      ethereumAddress: getEthereumSignerAddress(tx.injectiveAddress),
      injectiveAddress: getInjectiveSignerAddress(tx.injectiveAddress),
    };

    if (ofacList.includes(txWithAddresses.ethereumAddress.toLowerCase())) {
      throw new GeneralException(new Error('You cannot execute this transaction'));
    }

    try {
      return isCosmosWallet(this.walletStrategy.wallet)
        ? await this.broadcastDirectSignWithFeeDelegation(txWithAddresses)
        : await this.broadcastEip712WithFeeDelegation(txWithAddresses);
    } catch (e) {
      this.walletStrategy.emit(WalletStrategyEmitterEventType.TransactionFail);

      if (isThrownException(e)) {
        throw e;
      }

      throw new TransactionException(new Error(String(e)));
    }
  }

  /** The connected EVM wallet's chain id, which must belong to the broadcaster's network. */
  async getEvmChainId(): Promise<number> {
    const { walletStrategy, options } = this;

    if (!isEvmBrowserWallet(walletStrategy.wallet)) {
      return this.evmChainId;
    }

    const mainnetEvmIds: number[] = [EvmChainId.Mainnet, EvmChainId.MainnetEvm];
    const testnetEvmIds: number[] = [EvmChainId.Sepolia, EvmChainId.TestnetEvm];

    try {
      const chainId = await walletStrategy.getEthereumChainId();

      if (!chainId) {
        return this.evmChainId;
      }

      const evmChainId = Number.parseInt(chainId, 16);

      if (Number.isNaN(evmChainId)) {
        return this.evmChainId;
      }

      if (
        (isMainnet(options.network) && !mainnetEvmIds.includes(evmChainId)) ||
        (isTestnet(options.network) && !testnetEvmIds.includes(evmChainId))
      ) {
        throw new WalletException(new Error('Your selected network is incorrect'));
      }

      return evmChainId;
    } catch (e) {
      throw new WalletException(toError(e));
    }
  }

  private async broadcastEip712WithFeeDelegation(tx: TxWithAddresses): Promise<TxResponse> {
    const { endpoints, walletStrategy } = this;
    const txTimeoutInBlocks = this.resolveTimeoutInBlocks(tx.txTimeoutInBlocks);
    const msgs = Array.isArray(tx.msgs) ? tx.msgs : [tx.msgs];
    const web3Msgs = msgs.map(msg => msg.toWeb3());
    const evmChainId = await this.getEvmChainId();
    const transactionApi = this.createWeb3GwApi();
    const txTimeoutInSeconds = txTimeoutInBlocks * DEFAULT_BLOCK_TIME_IN_SECONDS;

    let timeoutHeight = this.resolveOptionalTimeoutHeight(tx, tx.latestHeight, txTimeoutInBlocks);

    if (timeoutHeight === undefined && this.txTimeoutOnFeeDelegation) {
      const latestHeight = await this.withHeaders(new ChainGrpcTendermintApi(endpoints.grpc)).fetchLatestBlockHeight();
      timeoutHeight = this.resolveTimeoutHeight(tx, latestHeight.toString(), txTimeoutInBlocks);
    }

    walletStrategy.emit(WalletStrategyEmitterEventType.TransactionPreparationStart);

    const { gasLimit, estimateGas } = getGasOptionsBasedOnMessage({ msgs, simulateTx: this.simulateTx });
    const prepareTxResponse = await transactionApi.prepareTxRequest({
      timeoutHeight,
      memo: tx.memo,
      message: web3Msgs,
      address: tx.ethereumAddress,
      chainId: evmChainId,
      gasLimit,
      estimateGas,
      eip712Version: resolveEip712Version(walletStrategy.wallet, this.options.eip712Version),
    });

    walletStrategy.emit(WalletStrategyEmitterEventType.TransactionPreparationEnd);

    const signature = await walletStrategy.signEip712TypedData(prepareTxResponse.data, tx.ethereumAddress, {
      txTimeout: txTimeoutInSeconds,
    });

    return this.broadcastAndWait(async () => {
      const { txHash } = await transactionApi.broadcastTxRequest({
        signature,
        message: web3Msgs,
        txResponse: prepareTxResponse,
        chainId: evmChainId,
      });
      return txHash;
    }, txTimeoutInSeconds * 1000);
  }

  private async broadcastDirectSignWithFeeDelegation(tx: TxWithAddresses): Promise<TxResponse> {
    const { chainId, endpoints, walletStrategy } = this;
    const txTimeoutInBlocks = this.resolveTimeoutInBlocks(tx.txTimeoutInBlocks);
    const msgs = Array.isArray(tx.msgs) ? tx.msgs : [tx.msgs];

    if (walletStrategy.getWallet() === Wallet.Keplr) {
      if ((await walletStrategy.getWalletDeviceType()) === WalletDeviceType.Hardware) {
        throw new GeneralException(
          new Error('Keplr + Ledger is not available with fee delegation. Connect with Ledger directly.'),
        );
      }
    }

    const cosmosWallet = walletStrategy.getCosmosWallet(chainId);
    const feePayerPublicKey = PublicKey.fromBase64(await this.fetchFeePayerPubKey(this.options.feePayerPubKey));
    const feePayer = feePayerPublicKey.toAddress().address;
    const transactionApi = this.createWeb3GwApi();

    const fetchAccountBlockDetails = async () => {
      try {
        return await this.fetchAccountAndBlockDetails(tx);
      } catch (e) {
        if (!isThrownException(e) || !e.message.toLowerCase().includes(`account ${tx.injectiveAddress} not found`)) {
          throw e;
        }

        await transactionApi.prepareCosmosTxRequest({
          address: tx.injectiveAddress,
          message: msgs.map(msg => msg.toWeb3Gw()),
          memo: tx.memo,
          estimateGas: this.simulateTx,
        });

        return this.fetchAccountAndBlockDetails(tx);
      }
    };

    const [{ baseAccount, latestHeight }, { baseAccount: feePayerBaseAccount }, pubKey] = await Promise.all([
      fetchAccountBlockDetails(),
      this.withHeaders(new ChainGrpcAuthApi(endpoints.grpc)).fetchAccount(feePayer),
      walletStrategy.getPubKey(),
    ]);

    const timeoutHeight = this.resolveTimeoutHeight(
      tx,
      latestHeight,
      this.txTimeoutOnFeeDelegation ? txTimeoutInBlocks : DEFAULT_BLOCK_TIMEOUT_HEIGHT,
    );
    const { gas, estimateGas } = getGasOptionsBasedOnMessage({
      msgs,
      gas: tx.gas?.gas,
      simulateTx: this.simulateTx,
    });

    const txRaw = await this.createTxWithSignersAndStdFee(
      {
        chainId,
        memo: tx.memo,
        message: msgs,
        timeoutHeight,
        signers: [
          { pubKey, accountNumber: baseAccount.accountNumber, sequence: baseAccount.sequence },
          {
            pubKey: feePayerPublicKey.toBase64(),
            accountNumber: feePayerBaseAccount.accountNumber,
            sequence: feePayerBaseAccount.sequence,
          },
        ],
        fee: getStdFee({ ...tx.gas, gas, payer: feePayer }),
      },
      estimateGas,
    );

    // Keplr checks the signer's balance against the fee, which the fee payer pays.
    await cosmosWallet.disableGasCheck?.(chainId);

    walletStrategy.emit(WalletStrategyEmitterEventType.TransactionPreparationStart);

    const directSignResponse = await walletStrategy.signCosmosTransaction({
      txRaw,
      chainId,
      address: tx.injectiveAddress,
      accountNumber: baseAccount.accountNumber,
    });

    walletStrategy.emit(WalletStrategyEmitterEventType.TransactionPreparationEnd);

    const signedTxRaw = createTxRawFromSigResponse(directSignResponse);

    return this.broadcastAndWait(
      async () => {
        const { txHash } = await transactionApi.broadcastCosmosTxRequest({
          txRaw: signedTxRaw,
          address: tx.injectiveAddress,
          signature: directSignResponse.signature.signature,
          pubKey: directSignResponse.signature.pub_key || { value: pubKey, type: ETHSECP256K1_PUB_KEY_TYPE },
        });
        await cosmosWallet.enableGasCheck?.(chainId);
        return txHash;
      },
      txTimeoutInBlocks * DEFAULT_BLOCK_TIME_IN_SECONDS * 1000,
    );
  }

  /** Broadcasts, then polls for inclusion; retries the whole step on retryable chain errors (mempool full). */
  private async broadcastAndWait(broadcast: () => Promise<string>, timeout: number): Promise<TxResponse> {
    const { walletStrategy } = this;
    const attempt = async () => {
      walletStrategy.emit(WalletStrategyEmitterEventType.TransactionBroadcastStart);
      const txHash = await broadcast();
      walletStrategy.emit(WalletStrategyEmitterEventType.TransactionBroadcastSynced);
      const confirmedTx = await this.withHeaders(new TxGrpcApi(this.endpoints.grpc)).fetchTxPoll({ txHash, timeout });
      walletStrategy.emit(WalletStrategyEmitterEventType.TransactionBroadcastEnd);
      return confirmedTx;
    };

    for (let retries = 0; ; retries++) {
      try {
        return await attempt();
      } catch (e) {
        const retryConfig = isThrownException(e) ? this.getRetryConfig(e) : undefined;

        if (!retryConfig || retries >= retryConfig.maxRetries) {
          throw e;
        }

        await sleep(retryConfig.timeout);
      }
    }
  }

  private getRetryConfig(exception: InjectiveException) {
    return RETRYABLE_ERRORS[`${exception.contextModule}-${exception.contextCode}`];
  }

  /** Base64 public key of the gateway's fee payer. */
  private async fetchFeePayerPubKey(existingFeePayerPubKey?: string): Promise<string> {
    if (existingFeePayerPubKey) {
      return existingFeePayerPubKey;
    }

    const { feePayerPubKey } = await this.createWeb3GwApi().fetchFeePayer();

    if (!feePayerPubKey) {
      throw new GeneralException(new Error('Please provide a feePayerPubKey'));
    }

    if (feePayerPubKey.key.startsWith('0x') || feePayerPubKey.key.length === 66) {
      return uint8ArrayToBase64(hexToUint8Array(feePayerPubKey.key));
    }

    return feePayerPubKey.key;
  }

  /** Without simulation the message-based gas is used; with it, the simulated gas times the buffer coefficient. */
  private async createTxWithSignersAndStdFee(
    args: CreateTransactionWithSignersArgs & { fee: StdFee },
    estimateGas: boolean,
  ): Promise<TxRaw> {
    if (!estimateGas) {
      return createTransactionWithSigners(args).txRaw;
    }

    const { txRaw: simulationTxRaw } = createTransactionWithSigners(args);
    simulationTxRaw.signatures = (Array.isArray(args.signers) ? args.signers : [args.signers]).map(
      () => new Uint8Array(0),
    );

    const { gasInfo } = await this.withHeaders(new TxGrpcApi(this.endpoints.grpc)).simulate(simulationTxRaw);

    if (!gasInfo.gasUsed) {
      return createTransactionWithSigners(args).txRaw;
    }

    const { payer, granter, feePayer } = args.fee;
    const fee = getStdFee({ payer, granter, feePayer, gas: gasInfo.gasUsed * this.gasBufferCoefficient });

    return createTransactionWithSigners({ ...args, fee }).txRaw;
  }

  private async fetchAccountAndBlockDetails(
    tx: TxWithAddresses,
  ): Promise<{ baseAccount: AuthBaseAccount; latestHeight?: string }> {
    const { endpoints } = this;
    const accountApi = this.withHeaders(new ChainGrpcAuthApi(endpoints.grpc));

    if (tx.latestHeight !== undefined || tx.timeoutHeight !== undefined) {
      const { baseAccount } = await accountApi.fetchAccount(tx.injectiveAddress);
      return { baseAccount, latestHeight: tx.latestHeight?.toString() };
    }

    const [{ baseAccount }, latestHeight] = await Promise.all([
      accountApi.fetchAccount(tx.injectiveAddress),
      this.withHeaders(new ChainGrpcTendermintApi(endpoints.grpc)).fetchLatestBlockHeight(),
    ]);

    return { baseAccount, latestHeight: latestHeight.toString() };
  }

  private resolveOptionalTimeoutHeight(
    tx: MsgBroadcasterTxOptions,
    latestHeight: number | string | undefined,
    txTimeoutInBlocks: number,
  ): number | undefined {
    if (tx.timeoutHeight !== undefined) {
      return Number(tx.timeoutHeight);
    }

    return latestHeight === undefined ? undefined : Number(latestHeight) + txTimeoutInBlocks;
  }

  private resolveTimeoutHeight(
    tx: MsgBroadcasterTxOptions,
    latestHeight: number | string | undefined,
    txTimeoutInBlocks: number,
  ): number {
    const timeoutHeight = this.resolveOptionalTimeoutHeight(tx, latestHeight, txTimeoutInBlocks);

    if (timeoutHeight === undefined) {
      throw new GeneralException(new Error('Please provide latestHeight or timeoutHeight'));
    }

    return timeoutHeight;
  }

  private resolveTimeoutInBlocks(override?: number): number {
    return typeof override === 'number' && Number.isInteger(override) && override > 0 ? override : this.txTimeout;
  }

  private createWeb3GwApi(): IndexerGrpcWeb3GwApi {
    return this.withHeaders(new IndexerGrpcWeb3GwApi(this.endpoints.web3gw || this.endpoints.indexer));
  }

  private withHeaders<T extends { setMetadata(map: Record<string, string>): T }>(client: T): T {
    return this.httpHeaders ? client.setMetadata(this.httpHeaders) : client;
  }
}
