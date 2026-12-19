import { type TypedDataDefinition, isHex } from 'viem';
import { TransactionException } from '../../../exceptions/index.js';
import { TxRaw } from '../../../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import {
  BroadcastCosmosTxRequest,
  type BroadcastCosmosTxResponse,
  BroadcastTxRequest,
  type BroadcastTxResponse,
  CosmosCoin,
  CosmosPubKey,
  CosmosTxFee,
  GetFeePayerRequest,
  type GetFeePayerResponse,
  InjectiveExchangeRPC,
  PrepareCosmosTxRequest,
  type PrepareCosmosTxResponse,
  PrepareTxRequest,
  type PrepareTxResponse,
} from '../../../proto/indexer/injective_exchange_rpc_pb.js';
import { DEFAULT_GAS_LIMIT, DEFAULT_GAS_PRICE } from '../../../utils/fee.js';
import type { EIP712WrapperVersion } from '../../../wallet-base/wallet.js';
import { base64ToUint8Array, fromUtf8, safeBigIntStringify, uint8ArrayToHex } from '../../utils/encoding.js';
import { recoverTypedSignaturePubKey } from '../../utils/transaction.js';
import { BaseGrpcConsumer } from '../base/BaseGrpcConsumer.js';

const DEFAULT_BRIDGE_FEE_DENOM = 'inj';
const DEFAULT_BRIDGE_FEE_PRICE = DEFAULT_GAS_PRICE.toString();

interface FeeArgs {
  estimateGas?: boolean;
  gasLimit?: number;
  feeDenom?: string;
  feePrice?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isTypedData = (value: unknown): value is TypedDataDefinition & { message: Record<string, unknown> } =>
  isRecord(value) && isRecord(value.types) && typeof value.primaryType === 'string' && isRecord(value.message);

const createFee = ({
  estimateGas = true,
  gasLimit = DEFAULT_GAS_LIMIT,
  feeDenom = DEFAULT_BRIDGE_FEE_DENOM,
  feePrice = DEFAULT_BRIDGE_FEE_PRICE,
}: FeeArgs): CosmosTxFee => {
  const fee = CosmosTxFee.create({ price: [CosmosCoin.create({ denom: feeDenom, amount: feePrice })] });

  if (!estimateGas) {
    fee.gas = BigInt(gasLimit);
  }

  return fee;
};

const encodeMessages = (message: unknown): Uint8Array[] =>
  (Array.isArray(message) ? message : [message]).map(msg => fromUtf8(safeBigIntStringify(msg)));

/**
 * Injective Web3Gateway (indexer `InjectiveExchangeRPC`): prepares and broadcasts fee-delegated transactions.
 * Upstream also prepares EIP-712 v1 requests, fee grants and transaction prerequisites.
 */
export class IndexerGrpcWeb3GwApi extends BaseGrpcConsumer {
  protected module = 'web3-gw';

  /** EIP-712 typed data (in `data`) for an Ethereum wallet to sign, with the fee payer's signature attached. */
  async prepareTxRequest({
    address,
    chainId,
    message,
    memo,
    timeoutHeight,
    eip712Version,
    ...fee
  }: FeeArgs & {
    /** Ethereum (0x) address of the signer. */
    address: string;
    chainId: number;
    /** `toWeb3()` JSON of each message. */
    message: unknown;
    memo?: string | number;
    timeoutHeight?: number;
    /** Omitted = gateway default (v2). */
    eip712Version?: EIP712WrapperVersion;
  }): Promise<PrepareTxResponse> {
    const request = PrepareTxRequest.create({
      chainId: BigInt(chainId),
      signerAddress: address,
      fee: createFee(fee),
      msgs: encodeMessages(message),
    });

    if (timeoutHeight !== undefined) {
      request.timeoutHeight = BigInt(timeoutHeight);
    }

    if (memo) {
      request.memo = memo.toString();
    }

    if (eip712Version) {
      request.eip712Wrapper = eip712Version;
    }

    return this.executeGrpcCall<PrepareTxRequest, PrepareTxResponse>(InjectiveExchangeRPC, 'PrepareTx', request);
  }

  /** Lets the gateway create the account of a first-time signer (used when the chain does not know it yet). */
  async prepareCosmosTxRequest({
    address,
    message,
    memo,
    timeoutHeight,
    ...fee
  }: FeeArgs & {
    address: string;
    message: unknown;
    memo?: string | number;
    timeoutHeight?: number;
  }): Promise<PrepareCosmosTxResponse> {
    const request = PrepareCosmosTxRequest.create({
      fee: createFee(fee),
      senderAddress: address,
      msgs: encodeMessages(message),
    });

    if (timeoutHeight !== undefined) {
      request.timeoutHeight = BigInt(timeoutHeight);
    }

    if (memo) {
      request.memo = memo.toString();
    }

    return this.executeGrpcCall<PrepareCosmosTxRequest, PrepareCosmosTxResponse>(
      InjectiveExchangeRPC,
      'PrepareCosmosTx',
      request,
    );
  }

  /**
   * Broadcasts an EIP-712-signed transaction from {@link prepareTxRequest}. The tx only reaches the mempool:
   * poll for its hash to know it was included.
   */
  async broadcastTxRequest({
    signature,
    chainId,
    message,
    txResponse,
  }: {
    signature: string;
    chainId: number;
    txResponse: PrepareTxResponse;
    message: unknown;
  }): Promise<BroadcastTxResponse> {
    const parsedTypedData: unknown = JSON.parse(txResponse.data);

    if (!isTypedData(parsedTypedData) || !isHex(signature)) {
      throw new TransactionException(new Error('Invalid EIP-712 typed data or signature'), {
        context: 'Web3Gateway.RecoverTypedSignaturePubKey',
        skipParsing: true,
      });
    }

    let publicKeyHex: string;
    try {
      publicKeyHex = await recoverTypedSignaturePubKey(parsedTypedData, signature);
    } catch (e) {
      throw new TransactionException(e instanceof Error ? e : new Error(String(e)), {
        context: 'Web3Gateway.RecoverTypedSignaturePubKey',
        skipParsing: true,
      });
    }

    const request = BroadcastTxRequest.create({
      mode: 'sync',
      chainId: BigInt(chainId),
      pubKey: CosmosPubKey.create({ type: txResponse.pubKeyType, key: publicKeyHex }),
      signature,
      tx: fromUtf8(safeBigIntStringify({ ...parsedTypedData.message, msgs: null })),
      feePayer: txResponse.feePayer,
      feePayerSig: txResponse.feePayerSig,
      msgs: encodeMessages(message),
    });

    // Gateway treats anything but V3 as V2, so only forward V3.
    if (txResponse.signMode === 'SIGN_MODE_EIP712_V3') {
      request.signMode = txResponse.signMode;
    }

    return this.executeGrpcCall<BroadcastTxRequest, BroadcastTxResponse>(InjectiveExchangeRPC, 'BroadcastTx', request);
  }

  /**
   * Broadcasts a DIRECT-signed Cosmos transaction whose auth info names the gateway's fee payer; the gateway adds
   * the fee payer's signature. The tx only reaches the mempool. Clears `txRaw.signatures`.
   * @param signature - base64 signature of the sender.
   * @param pubKey - sender public key, value in base64.
   */
  async broadcastCosmosTxRequest({
    address,
    signature,
    txRaw,
    pubKey,
  }: {
    address: string;
    signature: string;
    txRaw: TxRaw;
    pubKey: { type: string; value: string };
  }): Promise<BroadcastCosmosTxResponse> {
    txRaw.signatures = [];

    const request = BroadcastCosmosTxRequest.create({
      senderAddress: address,
      pubKey: CosmosPubKey.create({
        type: pubKey.type,
        key: `0x${uint8ArrayToHex(base64ToUint8Array(pubKey.value))}`,
      }),
      signature: `0x${uint8ArrayToHex(base64ToUint8Array(signature))}`,
      tx: TxRaw.toBinary(txRaw),
    });

    return this.executeGrpcCall<BroadcastCosmosTxRequest, BroadcastCosmosTxResponse>(
      InjectiveExchangeRPC,
      'BroadcastCosmosTx',
      request,
    );
  }

  async fetchFeePayer(): Promise<GetFeePayerResponse> {
    return this.executeGrpcCall<GetFeePayerRequest, GetFeePayerResponse>(
      InjectiveExchangeRPC,
      'GetFeePayer',
      GetFeePayerRequest.create(),
    );
  }
}
