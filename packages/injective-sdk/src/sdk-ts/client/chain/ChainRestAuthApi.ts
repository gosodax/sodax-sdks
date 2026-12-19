import { HttpRequestException } from '../../../exceptions/index.js';
import type { BaseAccountRestResponse } from '../../core/accounts/BaseAccount.js';

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;
/** 410 Gone (pruned) and 413 never succeed on retry. */
const NON_RETRYABLE_STATUS = new Set([410, 413]);

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type AccountRestResponse =
  | { account: { base_account: BaseAccountRestResponse } }
  | { account: BaseAccountRestResponse };

/** Cosmos LCD auth API. Upstream uses axios; this uses `fetch` with the same retry policy (3 attempts). */
export class ChainRestAuthApi {
  private readonly endpoint: string;

  constructor(endpoint: string) {
    this.endpoint = endpoint.replace(/\/$/, '');
  }

  /** Base account (number, sequence, public key) of an `inj1…` (EthAccount) or plain Cosmos address. */
  public async fetchCosmosAccount(address: string): Promise<BaseAccountRestResponse> {
    const url = `${this.endpoint}/cosmos/auth/v1beta1/accounts/${address}`;

    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new HttpRequestException(
            new Error(`${response.status} ${response.statusText}: ${await response.text()}`),
            {
              code: response.status,
              context: url,
              contextModule: 'auth',
            },
          );
        }
        const { account }: AccountRestResponse = await response.json();
        return 'base_account' in account ? account.base_account : account;
      } catch (e) {
        const nonRetryable = e instanceof HttpRequestException && NON_RETRYABLE_STATUS.has(e.code ?? 0);
        if (attempt >= RETRY_ATTEMPTS || nonRetryable) {
          throw e instanceof HttpRequestException
            ? e
            : new HttpRequestException(e instanceof Error ? e : new Error(String(e)), {
                context: url,
                contextModule: 'auth',
              });
        }
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }
}
