import { Buffer } from 'buffer';
import { decodeBase58 } from '../core/bytes.js';
import type { PublicKeyLike } from '../core/public-key.js';
import { SendTransactionError, SolanaJSONRPCError, TransactionExpiredBlockheightExceededError } from './errors.js';
import { type Guard, isArrayOf, isNullable, isNumber, isObjectOf, isOptional, isString } from './guards.js';
import {
  isAccountInfo,
  isLatestBlockhash,
  isSignatureStatus,
  isSimulatedTransaction,
  isTokenAmount,
  isTransactionResponse,
  type SignatureStatus,
  toAccountInfo,
  toTransactionResponse,
} from './schemas.js';
import type {
  AccountInfo,
  BlockhashWithExpiryBlockHeight,
  Commitment,
  ConnectionConfig,
  RpcResponseAndContext,
  SendOptions,
  SignatureResult,
  SimulatedTransaction,
  TokenAmount,
  TransactionResponse,
} from './types.js';

const TOO_MANY_REQUESTS = 429;
const MAX_RATE_LIMIT_RETRIES = 4;
const FIRST_RETRY_DELAY_MS = 500;
const CONFIRMATION_POLL_MS = 1000;
const POLLS_PER_EXPIRY_CHECK = 5;
const MAX_UNANSWERED_EXPIRY_CHECKS = 6;
const SIGNATURE_LENGTH = 64;

type RpcError = { code?: unknown; message: string; data?: unknown };
type RpcResult<T> = { result: T } | { error: RpcError };

const isRpcFailure = /* @__PURE__ */ (() =>
  isObjectOf<{ error: RpcError }>({
    error: isObjectOf<RpcError>({
      code: (_): _ is unknown => true,
      message: isString,
      data: (_): _ is unknown => true,
    }),
  }))();
const hasLogs = /* @__PURE__ */ (() =>
  isObjectOf<{ logs?: string[] | null }>({ logs: isOptional(isNullable(isArrayOf(isString))) }))();

const withContext = <T>(guard: Guard<T>): Guard<RpcResponseAndContext<T>> =>
  isObjectOf<RpcResponseAndContext<T>>({ context: isObjectOf<{ slot: number }>({ slot: isNumber }), value: guard });

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

const describe = (error: unknown): string => String(error);

function hasReached({ confirmationStatus }: SignatureStatus, commitment: Commitment | undefined): boolean {
  switch (commitment) {
    case 'confirmed':
    case 'single':
    case 'singleGossip':
      return confirmationStatus !== 'processed';
    case 'finalized':
    case 'max':
    case 'root':
      return confirmationStatus !== 'processed' && confirmationStatus !== 'confirmed';
    default:
      return true;
  }
}

/** The Solana JSON-RPC calls SODAX makes, with web3.js's method names, requests and error text. */
export class Connection {
  readonly rpcEndpoint: string;
  readonly commitment?: Commitment;
  readonly #config: ConnectionConfig;
  #lastRequestId = 0;

  constructor(endpoint: string, commitmentOrConfig: Commitment | ConnectionConfig = {}) {
    if (!/^https?:/.test(endpoint)) throw new TypeError('Endpoint URL must start with `http:` or `https:`.');
    this.rpcEndpoint = endpoint;
    this.#config = typeof commitmentOrConfig === 'string' ? { commitment: commitmentOrConfig } : commitmentOrConfig;
    this.commitment = this.#config.commitment;
  }

  async getBalance(publicKey: PublicKeyLike): Promise<number> {
    const address = publicKey.toBase58();
    try {
      const response = await this.#call('getBalance', [address, ...this.#options()], withContext(isNumber));
      return unwrap(response, `failed to get balance for ${address}`).value;
    } catch (error) {
      throw new Error(`failed to get balance of account ${address}: ${describe(error)}`);
    }
  }

  async getTokenAccountBalance(tokenAccount: PublicKeyLike): Promise<RpcResponseAndContext<TokenAmount>> {
    const params = [tokenAccount.toBase58(), ...this.#options()];
    const response = await this.#call('getTokenAccountBalance', params, withContext(isTokenAmount));
    return unwrap(response, 'failed to get token account balance');
  }

  async getAccountInfo(publicKey: PublicKeyLike): Promise<AccountInfo | null> {
    const address = publicKey.toBase58();
    try {
      const params = [address, ...this.#options({ encoding: 'base64' })];
      const response = await this.#call('getAccountInfo', params, withContext(isNullable(isAccountInfo)));
      const { value } = unwrap(response, `failed to get info about account ${address}`);
      return value && toAccountInfo(value);
    } catch (error) {
      throw new Error(`failed to get info about account ${address}: ${describe(error)}`);
    }
  }

  async getMultipleAccountsInfo(publicKeys: PublicKeyLike[]): Promise<(AccountInfo | null)[]> {
    const addresses = publicKeys.map(key => key.toBase58());
    const params = [addresses, ...this.#options({ encoding: 'base64' })];
    const response = await this.#call('getMultipleAccounts', params, withContext(isArrayOf(isNullable(isAccountInfo))));
    const { value } = unwrap(response, `failed to get info for accounts ${addresses}`);
    return value.map(account => account && toAccountInfo(account));
  }

  async getLatestBlockhash(
    commitmentOrConfig: Commitment | { commitment?: Commitment; minContextSlot?: number } = {},
  ): Promise<BlockhashWithExpiryBlockHeight> {
    const { commitment, ...config } =
      typeof commitmentOrConfig === 'string' ? { commitment: commitmentOrConfig } : commitmentOrConfig;
    try {
      const params = this.#options({}, commitment, config);
      const response = await this.#call('getLatestBlockhash', params, withContext(isLatestBlockhash));
      return unwrap(response, 'failed to get latest blockhash').value;
    } catch (error) {
      throw new Error(`failed to get recent blockhash: ${describe(error)}`);
    }
  }

  async getTransaction(
    signature: string,
    { commitment, ...config }: { commitment?: 'confirmed' | 'finalized'; maxSupportedTransactionVersion?: number } = {},
  ): Promise<TransactionResponse | null> {
    const params = [signature, ...this.#options({}, commitment, config)];
    const response = await this.#call('getTransaction', params, isNullable(isTransactionResponse));
    const transaction = unwrap(response, 'failed to get transaction');
    return transaction && toTransactionResponse(transaction);
  }

  async simulateTransaction(transaction: {
    serialize(): Uint8Array;
  }): Promise<RpcResponseAndContext<SimulatedTransaction>> {
    const encoded = Buffer.from(transaction.serialize()).toString('base64');
    const params = [encoded, { encoding: 'base64', commitment: this.commitment }];
    const response = await this.#call('simulateTransaction', params, withContext(isSimulatedTransaction));
    if ('error' in response) throw new Error(`failed to simulate transaction: ${response.error.message}`);
    return response.result;
  }

  async sendRawTransaction(rawTransaction: ArrayLike<number>, options: SendOptions = {}): Promise<string> {
    const { skipPreflight, maxRetries, minContextSlot } = options;
    const preflightCommitment = skipPreflight ? 'processed' : (options.preflightCommitment ?? this.commitment);
    const config = {
      encoding: 'base64',
      maxRetries: maxRetries ?? undefined,
      minContextSlot: minContextSlot ?? undefined,
      skipPreflight: skipPreflight || undefined,
      preflightCommitment,
    };
    const encoded = Buffer.from(Uint8Array.from(rawTransaction)).toString('base64');
    const response = await this.#call('sendTransaction', [encoded, config], isString);
    if ('error' in response) {
      const { message, data } = response.error;
      const logs = hasLogs(data) ? (data.logs ?? undefined) : undefined;
      throw new SendTransactionError({
        action: skipPreflight ? 'send' : 'simulate',
        transactionMessage: message,
        logs,
      });
    }
    return response.result;
  }

  /** Polls until the transaction reaches `commitment`; throws once its blockhash expires. */
  async confirmTransaction(
    { signature, lastValidBlockHeight }: BlockhashWithExpiryBlockHeight & { signature: string },
    commitment: Commitment | undefined = this.commitment,
  ): Promise<RpcResponseAndContext<SignatureResult>> {
    assertSignature(signature);
    let unanswered = 0;
    for (let poll = 0; ; poll++) {
      const isExpired =
        poll % POLLS_PER_EXPIRY_CHECK === 0 && (await this.#getBlockHeight(commitment)) > lastValidBlockHeight;
      const status = await this.#getSignatureStatus(signature);
      if (status instanceof Error) {
        // Not knowing the status is not proof of expiry: the transaction may have landed.
        if (isExpired && ++unanswered === MAX_UNANSWERED_EXPIRY_CHECKS) throw status;
      } else {
        const { context, value } = status;
        if (value && hasReached(value, commitment)) return { context, value: { err: value.err } };
        if (isExpired) throw new TransactionExpiredBlockheightExceededError(signature);
      }
      await sleep(CONFIRMATION_POLL_MS);
    }
  }

  /** Returns -1 when the node can't answer, so confirmation keeps polling. */
  async #getBlockHeight(commitment: Commitment | undefined): Promise<number> {
    try {
      const response = await this.#call('getBlockHeight', this.#options({}, commitment), isNumber);
      return unwrap(response, 'failed to get block height information');
    } catch {
      return -1;
    }
  }

  async #getSignatureStatus(signature: string): Promise<RpcResponseAndContext<SignatureStatus | null> | Error> {
    try {
      const guard = withContext(isArrayOf(isNullable(isSignatureStatus)));
      const response = await this.#call('getSignatureStatuses', [[signature]], guard);
      const { context, value } = unwrap(response, 'failed to get signature status');
      return { context, value: value[0] ?? null };
    } catch (error) {
      return error instanceof Error ? error : new Error(describe(error));
    }
  }

  /** The trailing options parameter, left out when it would be empty. */
  #options(encoding: { encoding?: 'base64' } = {}, commitment = this.commitment, config: object = {}): object[] {
    const options = { ...encoding, ...(commitment && { commitment }), ...config };
    return Object.keys(options).length > 0 ? [options] : [];
  }

  async #call<T>(method: string, params: unknown[], isResult: Guard<T>): Promise<RpcResult<T>> {
    this.#lastRequestId += 1;
    const body = JSON.stringify({ jsonrpc: '2.0', id: String(this.#lastRequestId), method, params });
    const response: unknown = JSON.parse(await this.#post(body));
    if (isRpcFailure(response)) return response;
    if (isObjectOf<{ result: T }>({ result: isResult })(response)) return response;
    throw new Error(`Unexpected ${method} response from the Solana RPC`);
  }

  async #post(body: string): Promise<string> {
    const { httpAgent, httpHeaders, disableRetryOnRateLimit } = this.#config;
    const init = {
      method: 'POST',
      body,
      headers: Object.assign({ 'Content-Type': 'application/json' }, httpHeaders),
      ...(httpAgent ? { agent: httpAgent } : {}),
    };

    let response = await this.#fetch(this.rpcEndpoint, init);
    let delay = FIRST_RETRY_DELAY_MS;
    for (let retry = 0; retry < MAX_RATE_LIMIT_RETRIES; retry++) {
      if (response.status !== TOO_MANY_REQUESTS || disableRetryOnRateLimit) break;
      console.error(
        `Server responded with ${response.status} ${response.statusText}.  Retrying after ${delay}ms delay...`,
      );
      await sleep(delay);
      delay *= 2;
      response = await this.#fetch(this.rpcEndpoint, init);
    }

    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${text}`);
    return text;
  }

  async #fetch(...request: Parameters<typeof globalThis.fetch>): Promise<Response> {
    const { fetch = globalThis.fetch, fetchMiddleware } = this.#config;
    if (!fetchMiddleware) return fetch(...request);
    const modified = await new Promise<Parameters<typeof globalThis.fetch>>(resolve => {
      fetchMiddleware(request[0], request[1], (...args) => resolve(args));
    });
    return fetch(...modified);
  }
}

function unwrap<T>(response: RpcResult<T>, failure: string): T {
  if ('error' in response) throw new SolanaJSONRPCError({ code: undefined, ...response.error }, failure);
  return response.result;
}

function assertSignature(signature: string): void {
  let bytes: Uint8Array;
  try {
    bytes = decodeBase58(signature);
  } catch {
    throw new Error(`signature must be base58 encoded: ${signature}`);
  }
  if (bytes.length !== SIGNATURE_LENGTH) throw new Error('signature has invalid length');
}
