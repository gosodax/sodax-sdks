import { fromHex } from 'viem';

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
import type { RateLimitConfig } from '../../types/types.js';
import type { ConfigService } from '../../config/ConfigService.js';
import { sleep } from '../../utils/shared-utils.js';
import {
  getIntentRelayChainId,
  ChainKeys,
  type FillData,
  type FillIntent,
  type NearRawTransaction,
  type NearChainKey,
  type NearRawTransactionReceipt,
  type INearWalletProvider,
  type Result,
  type TxReturnType,
  isNativeToken,
} from '@sodax/types';
import { JsonRpcProvider } from 'near-api-js';
import { UnknownTransactionError } from 'near-api-js/rpc-errors';

export type QueryResponse = string | number | boolean | object | undefined;
export type CallResponse = string | number | object | bigint | boolean;

export const NEAR_DEFAULT_GAS = BigInt('300000000000000'); // 30 TGas derived from near documentation as max limit
export const NEAR_STORAGE_DEPOSIT = BigInt('1250000000000000000000'); // 0.00125 NEAR
/** How long the RPC must keep answering UNKNOWN_TRANSACTION before a receipt wait reports `not_found`. */
export const NEAR_TX_NOT_FOUND_GRACE_MS = 30_000;

export class NearSpokeService {
  private readonly config: ConfigService;
  public readonly rpcProvider: JsonRpcProvider;
  private readonly pollingIntervalMs: number;
  private readonly maxTimeoutMs: number;

  public constructor(config: ConfigService) {
    this.config = config;
    // Only mainnet is supported, so the single NEAR chain config is used.
    const chainConfig = config.getChainConfig(ChainKeys.NEAR_MAINNET);
    this.rpcProvider = new JsonRpcProvider({ url: chainConfig.rpcUrl });
    this.pollingIntervalMs = chainConfig.pollingConfig.pollingIntervalMs;
    this.maxTimeoutMs = chainConfig.pollingConfig.maxTimeoutMs;
  }

  public async estimateGas(_: EstimateGasParams<NearChainKey>): Promise<bigint> {
    return NEAR_DEFAULT_GAS;
  }

  queryContract(contractId: string, method: string, args: {}): Promise<QueryResponse> {
    return this.rpcProvider.callFunction({ contractId, method, args });
  }

  public async getRateLimit(token: string, srcChainKey: NearChainKey): Promise<RateLimitConfig> {
    const res = (await this.queryContract(
      this.config.getChainConfig(srcChainKey).addresses.rateLimit,
      'get_rate_limit',
      {
        token: token,
      },
    )) as { max_available: number; available: number; rate_per_second: number } | undefined;
    if (res == null || res === undefined) {
      return {
        maxAvailable: 0,
        available: 0,
        ratePerSecond: 0,
      };
    }
    return {
      maxAvailable: res.max_available,
      available: res.available,
      ratePerSecond: res.rate_per_second,
    } as RateLimitConfig;
  }

  private toFillIntent(fillData: FillData): FillIntent {
    return {
      amount: fillData.amount.toString(),
      fill_id: fillData.fill_id.toString(),
      intent_hash: Array.from(fromHex(fillData.intent_hash, 'bytes')),
      receiver: Array.from(Buffer.from(fillData.receiver, 'utf-8')),
      solver: Array.from(fromHex(fillData.solver, 'bytes')),
      token: Array.from(Buffer.from(fillData.token, 'utf-8')),
    } as FillIntent;
  }

  async fillIntent(
    fromInfo: {
      srcAddress: string;
      srcChainKey: NearChainKey;
    },
    fillData: FillData,
    // NEP-141 requires exactly 1 yoctoNEAR attached to ft_transfer_call; the native-token branch below overrides this with the amount.
    deposit: bigint = BigInt('1'),
    gas: bigint = BigInt('300000000000000'),
  ): Promise<NearRawTransaction> {
    const intentFiller = this.config.getChainConfig(fromInfo.srcChainKey).addresses.intentFiller;
    if (isNativeToken(fromInfo.srcChainKey, fillData.token)) {
      deposit = BigInt(fillData.amount);
      return {
        signerId: fromInfo.srcAddress,
        params: {
          contractId: intentFiller,
          method: 'fill_intent',
          args: { fill: this.toFillIntent(fillData) },
          deposit: deposit,
          gas: gas,
        },
      };
    }
    return {
      signerId: fromInfo.srcAddress,
      params: {
        contractId: fillData.token,
        method: 'ft_transfer_call',
        args: {
          receiver_id: intentFiller,
          amount: fillData.amount.toString(),
          memo: '',
          msg: JSON.stringify(this.toFillIntent(fillData)),
        },
        deposit: deposit,
        gas: gas,
      },
    };
  }

  public async deposit<R extends boolean = false>(
    params: DepositParams<NearChainKey, R>,
  ): Promise<TxReturnType<NearChainKey, R>> {
    const inputParams = {
      token: params.token,
      to: Array.from(fromHex(params.to, 'bytes')),
      amount: params.amount.toString(),
      data: Array.from(fromHex(params.data, 'bytes')),
    };

    const assetManager = this.config.getChainConfig(params.srcChainKey).addresses.assetManager;
    let tx: NearRawTransaction;
    if (isNativeToken(params.srcChainKey, params.token)) {
      tx = {
        signerId: params.srcAddress,
        params: {
          contractId: assetManager,
          method: 'transfer',
          args: { to: inputParams.to, amount: inputParams.amount, data: inputParams.data },
          deposit: BigInt(inputParams.amount),
          gas: NEAR_DEFAULT_GAS,
        },
      };
    } else {
      tx = {
        signerId: params.srcAddress,
        params: {
          contractId: inputParams.token,
          method: 'ft_transfer_call',
          args: {
            receiver_id: assetManager,
            amount: inputParams.amount.toString(),
            memo: '',
            msg: JSON.stringify({
              to: inputParams.to,
              data: inputParams.data,
            }),
          },
          // NEP-141 requires exactly 1 yoctoNEAR attached to ft_transfer_call.
          deposit: BigInt('1'),
          gas: NEAR_DEFAULT_GAS,
        },
      };
    }

    if (params.raw === true) {
      return tx satisfies TxReturnType<NearChainKey, true> as TxReturnType<NearChainKey, R>;
    }
    return params.walletProvider.signAndSubmitTxn(tx) satisfies Promise<TxReturnType<NearChainKey, false>> as Promise<
      TxReturnType<NearChainKey, R>
    >;
  }

  /** Balance of the token in the spoke chain asset manager. */
  public async getDeposit(params: GetDepositParams<NearChainKey>): Promise<bigint> {
    const assetManager = this.config.getChainConfig(params.srcChainKey).addresses.assetManager;
    let bal: unknown;
    if (isNativeToken(params.srcChainKey, params.token)) {
      bal = await this.queryContract(assetManager, 'get_balance', {});
    } else {
      bal = await this.queryContract(params.token, 'ft_balance_of', {
        account_id: assetManager,
      });
    }

    if (typeof bal !== 'string') {
      throw new Error('[NearSpokeService.getDeposit] Failed to get balance. Unexpected response type.');
    }

    return BigInt(bal);
  }

  /** In smallest units (yoctoNEAR for native): native via `viewAccount().amount`, NEP-141 via `ft_balance_of`. */
  public async getWalletBalance(params: GetBalanceParams<NearChainKey>): Promise<bigint> {
    if (isNativeToken(params.srcChainKey, params.token)) {
      const account = await this.rpcProvider.viewAccount({ accountId: params.srcAddress });
      return BigInt(account.amount);
    }

    const bal = await this.queryContract(params.token.address, 'ft_balance_of', {
      account_id: params.srcAddress,
    });

    if (typeof bal !== 'string') {
      throw new Error('[NearSpokeService.getWalletBalance] Failed to get balance. Unexpected response type.');
    }

    return BigInt(bal);
  }

  public async getWalletBalances(params: GetBalancesParams<NearChainKey>): Promise<WalletBalanceMap> {
    const { srcChainKey, srcAddress, tokens } = params;
    const collector = createBalanceCollector({ logger: this.config.logger, chainKey: srcChainKey });
    await settleWalletBalances(collector, tokens, token => this.getWalletBalance({ srcChainKey, srcAddress, token }));
    return collector.finish();
  }

  /**
   * NEP-141 needs a one-time storage bond before an account can hold a token, so this gates every leg delivering a
   * token to NEAR. Always `true` for native NEAR.
   */
  public async isStorageRegistered(token: string, accountId: string): Promise<boolean> {
    if (isNativeToken(ChainKeys.NEAR_MAINNET, token)) {
      return true;
    }
    const balance = await this.queryContract(token, 'storage_balance_of', { account_id: accountId });
    return balance != null;
  }

  /**
   * Build (and unless `raw`, submit) a NEP-141 `storage_deposit` for `accountId`; throws for native NEAR. Override
   * `deposit` (default {@link NEAR_STORAGE_DEPOSIT}) if the token's `storage_balance_bounds.min` differs.
   */
  public async registerStorage<Raw extends boolean = false>(params: {
    token: string;
    accountId: string;
    walletProvider: INearWalletProvider;
    deposit?: bigint;
    raw?: Raw;
  }): Promise<TxReturnType<NearChainKey, Raw>> {
    if (isNativeToken(ChainKeys.NEAR_MAINNET, params.token)) {
      throw new Error('[NearSpokeService.registerStorage] Native NEAR has no NEP-141 storage registration.');
    }

    const tx: NearRawTransaction = {
      signerId: params.accountId,
      params: {
        contractId: params.token,
        method: 'storage_deposit',
        args: { account_id: params.accountId, registration_only: true },
        deposit: params.deposit ?? NEAR_STORAGE_DEPOSIT,
        gas: NEAR_DEFAULT_GAS,
      },
    } satisfies NearRawTransaction;

    if (params.raw === true) {
      return tx satisfies TxReturnType<NearChainKey, true> as TxReturnType<NearChainKey, Raw>;
    }

    return params.walletProvider.signAndSubmitTxn(tx) satisfies Promise<TxReturnType<NearChainKey, false>> as Promise<
      TxReturnType<NearChainKey, Raw>
    >;
  }

  public async sendMessage<Raw extends boolean>(
    params: SendMessageParams<NearChainKey, Raw>,
  ): Promise<TxReturnType<NearChainKey, Raw>> {
    const dstRelayChainId = getIntentRelayChainId(params.dstChainKey);

    const tx: NearRawTransaction = {
      signerId: params.srcAddress,
      params: {
        contractId: this.config.getChainConfig(params.srcChainKey).addresses.connection,
        method: 'send_message',
        args: {
          dst_address: Array.from(fromHex(params.dstAddress, 'bytes')),
          dst_chain_id: Number.parseInt(dstRelayChainId.toString()),
          payload: Array.from(fromHex(params.payload, 'bytes')),
        },
        deposit: BigInt('0'),
        gas: NEAR_DEFAULT_GAS, // TODO: estimate gas properly?
      },
    } satisfies NearRawTransaction;

    if (params.raw === true) {
      return tx satisfies TxReturnType<NearChainKey, true> as TxReturnType<NearChainKey, Raw>;
    }

    return params.walletProvider.signAndSubmitTxn(tx) satisfies Promise<TxReturnType<NearChainKey, false>> as Promise<
      TxReturnType<NearChainKey, Raw>
    >;
  }

  /** Max withdrawable limit for the token. */
  public async getLimit(token: string, srcChainKey: NearChainKey): Promise<bigint> {
    const rate_limit = await this.getRateLimit(token, srcChainKey);
    return BigInt(rate_limit.maxAvailable);
  }

  /** Currently available withdrawable amount for the token. */
  public async getAvailable(token: string, srcChainKey: NearChainKey): Promise<bigint> {
    const rate_limit = await this.getRateLimit(token, srcChainKey);
    return BigInt(rate_limit.available);
  }

  public async waitForTransactionReceipt(
    params: WaitForTxReceiptParams<NearChainKey>,
  ): Promise<Result<WaitForTxReceiptReturnType<NearChainKey>>> {
    const { txHash, pollingIntervalMs = this.pollingIntervalMs, maxTimeoutMs = this.maxTimeoutMs } = params;
    const accountId = this.config.getChainConfig(params.chainKey).addresses.assetManager;
    const maxRetries = Math.round(maxTimeoutMs / pollingIntervalMs);
    let unknownSince: number | undefined;

    for (let retry = 0; retry <= maxRetries; retry++) {
      try {
        const outcome = await this.rpcProvider.viewTransactionStatus({ txHash, accountId, waitUntil: 'FINAL' });
        unknownSince = undefined;

        const status = outcome?.status as Record<string, unknown> | undefined;
        if (status && ('SuccessValue' in status || 'SuccessReceiptId' in status)) {
          return { ok: true, value: { status: 'success', receipt: outcome satisfies NearRawTransactionReceipt } };
        }
        if (status && 'Failure' in status) {
          return {
            ok: true,
            value: { status: 'failure', error: new Error(`Transaction failed: ${JSON.stringify(status.Failure)}`) },
          };
        }
      } catch (error) {
        if (error instanceof UnknownTransactionError) {
          unknownSince ??= Date.now();
          if (Date.now() - unknownSince >= NEAR_TX_NOT_FOUND_GRACE_MS) {
            return {
              ok: true,
              value: {
                status: 'not_found',
                error: new Error(`NEAR transaction ${txHash} is unknown to the network`, { cause: error }),
              },
            };
          }
        } else {
          unknownSince = undefined;
        }
      }
      if (retry < maxRetries) {
        await sleep(pollingIntervalMs);
      }
    }

    return {
      ok: true,
      value: {
        status: 'timeout',
        error: new Error(`NEAR transaction ${txHash} was not confirmed after ${maxRetries} retries`),
      },
    };
  }
}
