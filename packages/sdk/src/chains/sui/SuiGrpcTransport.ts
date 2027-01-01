import type { SuiClientTypes } from '@mysten/sui/client';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import {
  type SuiExecutionResult,
  type SuiGasEstimate,
  type SuiObjectOwner,
  type SuiPaginatedCoins,
  type SuiRawTransactionReceipt,
  type SuiTransaction,
  type SuiTransactionEffects,
  type SuiTransport,
  type SuiWaitForTransactionParams,
  toSuiExecutionResult,
  toSuiExecutionStatus,
  toSuiPaginatedCoins,
} from '@sodax/types';
import { sleep } from '../../shared/utils/sleep.js';
import { toMystenTransaction } from './sui-utils.js';

const DEFAULT_GET_COINS_LIMIT = 10;
/** Every deposit build waits on this read, so bound it instead of inheriting the runtime's default. */
const LATEST_PACKAGE_ID_TIMEOUT_MS = 10_000;

function toSuiObjectOwner(owner: SuiClientTypes.ObjectOwner | null): SuiObjectOwner {
  switch (owner?.$kind) {
    case 'AddressOwner':
      return { AddressOwner: owner.AddressOwner };
    case 'ObjectOwner':
      return { ObjectOwner: owner.ObjectOwner };
    case 'Shared':
      return { Shared: { initial_shared_version: owner.Shared.initialSharedVersion } };
    default:
      return 'Immutable';
  }
}

function toSuiTransactionEffects(
  effects: SuiClientTypes.TransactionEffects,
  executedEpoch: string,
): SuiTransactionEffects {
  const gasObject = effects.gasObject;
  return {
    messageVersion: 'v1',
    status: toSuiExecutionStatus(effects.status),
    executedEpoch,
    gasUsed: effects.gasUsed,
    transactionDigest: effects.transactionDigest,
    gasObject: {
      owner: toSuiObjectOwner(gasObject?.outputOwner ?? null),
      reference: {
        objectId: gasObject?.objectId ?? '',
        version: gasObject?.outputVersion ?? '',
        digest: gasObject?.outputDigest ?? '',
      },
    },
    dependencies: effects.dependencies,
    eventsDigest: effects.eventsDigest,
  };
}

export class SuiGrpcTransport implements SuiTransport {
  public readonly endpoint: string;
  private client: Promise<SuiGrpcClient> | undefined;

  constructor(endpoint: string) {
    this.endpoint = endpoint;
  }

  /**
   * The gRPC client is most of Sui's download, so an app loads it with the first read. A failed load is retried.
   * `deadline` ends the wait for a download that stalls. The pending import stays: asking again joins the same download.
   */
  private loadClient(deadline?: AbortSignal): Promise<SuiGrpcClient> {
    this.client ??= import('@mysten/sui/grpc')
      // Only mainnet is supported; `network` only feeds the default Move Registry URL, which nothing here uses.
      .then(({ SuiGrpcClient }) => new SuiGrpcClient({ network: 'mainnet', baseUrl: this.endpoint }))
      .catch((error: unknown) => {
        this.client = undefined;
        throw error;
      });
    if (!deadline) return this.client;
    const expired = new Promise<never>((_, reject) => {
      deadline.addEventListener('abort', () => reject(deadline.reason), { once: true });
    });
    return Promise.race([this.client, expired]);
  }

  /** For a transaction that is already sent: a failed load says nothing about it, so only `deadline` ends the wait. */
  private async loadClientUntil(deadline: AbortSignal, retryIntervalMs: number): Promise<SuiGrpcClient> {
    while (true) {
      deadline.throwIfAborted();
      try {
        return await this.loadClient(deadline);
      } catch {
        if (!deadline.aborted) await sleep(retryIntervalMs);
      }
    }
  }

  async getCoins(
    owner: string,
    coinType: string,
    limit: number = DEFAULT_GET_COINS_LIMIT,
    cursor?: string | null,
  ): Promise<SuiPaginatedCoins> {
    const client = await this.loadClient();
    const response = await client.core.listCoins({ owner, coinType, limit, cursor: cursor ?? undefined });
    return toSuiPaginatedCoins(response, coinType);
  }

  async simulate(tx: SuiTransaction, sender: string): Promise<SuiExecutionResult> {
    const transaction = await toMystenTransaction(tx);
    transaction.setSenderIfNotSet(sender);
    // `checksEnabled: false` (as `devInspectTransactionBlock` did) allows calling public non-entry Move functions with no gas coin.
    const client = await this.loadClient();
    const result = await client.core.simulateTransaction({
      transaction,
      include: { commandResults: true },
      checksEnabled: false,
    });

    const command = result.commandResults?.[0];
    if (!command) {
      throw new Error(`transaction didn't return any values: ${JSON.stringify(result, null, 2)}`);
    }
    return toSuiExecutionResult(command);
  }

  async estimateGas(tx: SuiTransaction, sender: string): Promise<SuiGasEstimate> {
    const transaction = await toMystenTransaction(tx);
    transaction.setSenderIfNotSet(sender);
    const client = await this.loadClient();
    const result = await client.core.simulateTransaction({ transaction, include: { effects: true } });

    const effects = (result.Transaction ?? result.FailedTransaction)?.effects;
    if (!effects) {
      throw new Error('Transaction simulation returned no effects');
    }
    return effects.gasUsed;
  }

  async fetchLatestPackageId(objectId: string): Promise<string> {
    let object: SuiClientTypes.Object<{ json: true }>;
    const deadline = AbortSignal.timeout(LATEST_PACKAGE_ID_TIMEOUT_MS);
    try {
      const client = await this.loadClient(deadline);
      ({ object } = await client.core.getObject({
        objectId,
        include: { json: true },
        signal: deadline,
      }));
    } catch (error) {
      throw new Error('Failed to fetch asset manager id', { cause: error });
    }

    if (!object) {
      throw new Error('Asset manager id not found (no data)');
    }

    const fields = object.json;
    if (!fields) {
      throw new Error('Asset manager id not found (not a move object)');
    }

    if (!('latest_package_id' in fields)) {
      throw new Error('Asset manager id not found (no latest package id)');
    }

    const latestPackageId = fields['latest_package_id'];

    if (typeof latestPackageId !== 'string') {
      throw new Error('Asset manager id invalid (latest package id is not a string)');
    }

    if (!latestPackageId) {
      throw new Error('Asset manager id not found (no latest package id)');
    }

    return latestPackageId;
  }

  async waitForTransaction(params: SuiWaitForTransactionParams): Promise<SuiRawTransactionReceipt> {
    const pollingIntervalMs = Math.max(1, params.pollingIntervalMs);
    const startedAt = Date.now();
    const client = await this.loadClientUntil(AbortSignal.timeout(params.timeoutMs), pollingIntervalMs);
    const result = await client.core.waitForTransaction({
      digest: params.digest,
      include: { effects: true },
      // Not a shared `signal`: @mysten/sui joins one with `AbortSignal.any`, which Safari before 17.4 lacks.
      timeout: Math.max(0, params.timeoutMs - (Date.now() - startedAt)),
      // `pollSchedule` holds absolute offsets and repeats its last interval, so `[0, n]` polls now, then every `n` ms.
      pollSchedule: [0, pollingIntervalMs],
    });

    const transaction = result.Transaction ?? result.FailedTransaction;
    return {
      digest: transaction.digest,
      effects: transaction.effects ? toSuiTransactionEffects(transaction.effects, transaction.epoch ?? '0') : undefined,
    };
  }
}
