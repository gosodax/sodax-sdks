import { sha256 } from '@noble/hashes/sha2';
import { TxRaw } from '../../../../proto/core/cosmos/tx/v1beta1/tx_pb.js';
import {
  BroadcastMode,
  BroadcastTxRequest,
  type BroadcastTxResponse,
  GetTxRequest,
  type GetTxResponse,
  Service,
  SimulateRequest,
  type SimulateResponse,
} from '../../../../proto/core/cosmos/tx/v1beta1/service_pb.js';
import type { TxResponse as TxResponsePb } from '../../../../proto/core/cosmos/base/abci/v1beta1/abci_pb.js';
import { GrpcUnaryRequestException, TransactionException } from '../../../../exceptions/index.js';
import { DEFAULT_BLOCK_TIME_IN_SECONDS, DEFAULT_BLOCK_TIMEOUT_HEIGHT } from '../../../../utils/fee.js';
import { uint8ArrayToHex } from '../../../utils/encoding.js';
import { BaseGrpcConsumer } from '../../../client/base/BaseGrpcConsumer.js';

const DEFAULT_TX_POLL_INTERVAL_MS = 500;
const DEFAULT_TX_BLOCK_INCLUSION_TIMEOUT_IN_MS = Math.floor(
  DEFAULT_BLOCK_TIMEOUT_HEIGHT * DEFAULT_BLOCK_TIME_IN_SECONDS * 1000,
);

/** A Cosmos `TxResponse` with numeric height/gas and `txHash` in camel case. */
export type TxResponse = Omit<TxResponsePb, 'height' | 'gasWanted' | 'gasUsed'> & {
  height: number;
  gasWanted: number;
  gasUsed: number;
  txHash: string;
};

export interface TxClientSimulateResponse {
  result: { data: Uint8Array | string; log: string; eventsList: unknown[] };
  gasInfo: { gasWanted: number; gasUsed: number };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const toTxResponse = (txResponse: TxResponsePb): TxResponse => ({
  ...txResponse,
  height: Number(txResponse.height),
  gasWanted: Number(txResponse.gasWanted),
  gasUsed: Number(txResponse.gasUsed),
  txHash: txResponse.txhash,
});

const failedTx = (txResponse: TxResponsePb) =>
  new TransactionException(new Error(txResponse.rawLog), {
    contextCode: txResponse.code,
    contextModule: txResponse.codespace,
  });

/** Hash of a signed transaction, as the chain reports it (uppercase hex sha256 of the `TxRaw` bytes). */
const hashTxRaw = (txRaw: TxRaw): string => uint8ArrayToHex(sha256(TxRaw.toBinary(txRaw))).toUpperCase();

/** Cosmos tx service over gRPC-web: simulate, broadcast (then poll for inclusion) and lookup. */
export class TxGrpcApi extends BaseGrpcConsumer {
  protected module = 'TxGrpcApi';

  /**
   * @throws {TransactionException} when the transaction is included but failed (non-zero code).
   * @throws {GrpcUnaryRequestException} when it is not found or the lookup fails.
   */
  public async fetchTx(hash: string): Promise<TxResponse> {
    let txResponse: TxResponsePb | undefined;
    try {
      ({ txResponse } = await this.executeGrpcCall<GetTxRequest, GetTxResponse>(
        Service,
        'GetTx',
        GetTxRequest.create({ hash }),
      ));
    } catch {
      throw new GrpcUnaryRequestException(new Error('There was an issue while fetching transaction details'), {
        context: 'TxGrpcApi',
        contextModule: 'fetch-tx',
      });
    }

    if (!txResponse) {
      throw new GrpcUnaryRequestException(new Error(`The transaction with ${hash} is not found`), {
        context: 'TxGrpcApi',
        contextModule: 'fetch-tx',
      });
    }

    if (txResponse.code !== 0) {
      throw failedTx(txResponse);
    }

    return toTxResponse(txResponse);
  }

  /** Polls {@link fetchTx} until the transaction is included, it fails, or `timeout` elapses. */
  public async fetchTxPoll({
    txHash,
    timeout = DEFAULT_TX_BLOCK_INCLUSION_TIMEOUT_IN_MS,
    pollingInterval = DEFAULT_TX_POLL_INTERVAL_MS,
  }: {
    txHash: string;
    timeout?: number;
    pollingInterval?: number;
  }): Promise<TxResponse> {
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const start = Date.now();
      try {
        return await this.fetchTx(txHash);
      } catch (e) {
        if (e instanceof TransactionException) {
          throw e;
        }
      }
      await sleep(Math.max(0, Math.min(pollingInterval - (Date.now() - start), deadline - Date.now())));
    }

    throw new GrpcUnaryRequestException(
      new Error(`Transaction was not included in a block before timeout of ${timeout}ms`),
      {
        context: 'TxGrpcApi',
        contextModule: 'fetch-tx-poll',
      },
    );
  }

  public async simulate(txRaw: TxRaw): Promise<TxClientSimulateResponse> {
    try {
      const response = await this.executeGrpcCall<SimulateRequest, SimulateResponse>(
        Service,
        'Simulate',
        SimulateRequest.create({ txBytes: TxRaw.toBinary(txRaw) }),
      );

      return {
        result: {
          data: response.result?.data || '',
          log: response.result?.log || '',
          eventsList: response.result?.events || [],
        },
        gasInfo: {
          gasWanted: response.gasInfo ? Number(response.gasInfo.gasWanted) : 0,
          gasUsed: response.gasInfo ? Number(response.gasInfo.gasUsed) : 0,
        },
      };
    } catch (e) {
      throw new TransactionException(e instanceof Error ? e : new Error(String(e)), {
        context: 'TxGrpcApi.simulate',
        skipParsing: true,
      });
    }
  }

  /**
   * Broadcasts in SYNC mode, then waits for inclusion.
   * @param txTimeout - blocks to wait for inclusion (default 60, ~42 s).
   */
  public async broadcast(txRaw: TxRaw, { txTimeout }: { txTimeout?: number } = {}): Promise<TxResponse> {
    const timeout = (txTimeout || DEFAULT_BLOCK_TIMEOUT_HEIGHT) * DEFAULT_BLOCK_TIME_IN_SECONDS * 1000;
    const txHash = hashTxRaw(txRaw);

    let response: BroadcastTxResponse;
    try {
      response = await this.executeGrpcCall<BroadcastTxRequest, BroadcastTxResponse>(
        Service,
        'BroadcastTx',
        BroadcastTxRequest.create({ txBytes: TxRaw.toBinary(txRaw), mode: BroadcastMode.SYNC }),
      );
    } catch (e) {
      if (e instanceof TransactionException || e instanceof GrpcUnaryRequestException) {
        throw e;
      }
      throw new TransactionException(e instanceof Error ? e : new Error(String(e)));
    }

    const { txResponse } = response;

    if (!txResponse) {
      throw new GrpcUnaryRequestException(new Error('The transaction has failed to be broadcasted'), {
        context: 'TxGrpcApi.broadcast',
        contextModule: 'broadcast',
      });
    }

    if (txResponse.code !== 0) {
      throw failedTx(txResponse);
    }

    return this.fetchTxPoll({ txHash: txResponse.txhash || txHash, timeout });
  }
}
