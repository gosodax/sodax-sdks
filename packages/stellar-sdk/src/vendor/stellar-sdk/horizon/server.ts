/* tslint:disable:variable-name no-namespace */

import type { Config } from "../config.js";
import { assertSecureUrl } from "../utils/url.js";

import { AccountCallBuilder } from "./account_call_builder.js";
import { AccountResponse } from "./account_response.js";
import { LedgerCallBuilder } from "./ledger_call_builder.js";
import { TransactionCallBuilder } from "./transaction_call_builder.js";
import {
  createHttpClient,
} from "./horizon_axios_client.js";
import type { HttpClient } from "../http-client/types.js";






// SODAX: kept only the methods SODAX calls; streaming, federation and the other endpoints are removed.
/**
 * Server handles the network connection to a [Horizon](https://developers.stellar.org/docs/data/horizon)
 * instance and exposes an interface for requests to that instance.
 *
 * @param serverURL - Horizon Server URL (ex. `https://horizon-testnet.stellar.org`).
 * @param opts - (optional) Options object
 */
export class HorizonServer {
  /**
   * Horizon Server URL (ex. `https://horizon-testnet.stellar.org`)
   *
   * TODO: Solve `this.serverURL`.
   */
  public readonly serverURL: URL;

  /**
   * HTTP client instance for making requests to Horizon.
   * Exposes interceptors, defaults, and other configuration options.
   *
   * @example
   * ```ts
   * // Add authentication header
   * server.httpClient.defaults.headers['Authorization'] = 'Bearer token';
   *
   * // Add request interceptor
   * server.httpClient.interceptors.request.use((config) => {
   *   console.log('Request:', config.url);
   *   return config;
   * });
   * ```
   */
  public readonly httpClient: HttpClient;
  constructor(serverURL: string, opts: HorizonServer.Options = {}) {
    this.serverURL = new URL(serverURL);

    const customHeaders: Record<string, string> = {};

    if (opts.appName) {
      customHeaders["X-App-Name"] = opts.appName;
    }
    if (opts.appVersion) {
      customHeaders["X-App-Version"] = opts.appVersion;
    }
    if (opts.authToken) {
      customHeaders["X-Auth-Token"] = opts.authToken;
    }
    if (opts.headers) {
      Object.assign(customHeaders, opts.headers);
    }

    this.httpClient = createHttpClient(customHeaders);

    assertSecureUrl(
      this.serverURL,
      opts.allowHttp,
      "Cannot connect to insecure horizon server",
    );
  }







  /**
   * @returns New {@link AccountCallBuilder} object configured by a current Horizon server configuration.
   */
  public accounts(): AccountCallBuilder {
    return new AccountCallBuilder(this.serverURL, this.httpClient);
  }


  /**
   * @returns New {@link LedgerCallBuilder} object configured by a current Horizon server configuration.
   */
  public ledgers(): LedgerCallBuilder {
    return new LedgerCallBuilder(this.serverURL, this.httpClient);
  }

  /**
   * @returns New {@link TransactionCallBuilder} object configured by a current Horizon server configuration.
   */
  public transactions(): TransactionCallBuilder {
    return new TransactionCallBuilder(this.serverURL, this.httpClient);
  }












  /**
   * Fetches an account's most current state in the ledger, then creates and
   * returns an {@link AccountResponse} object.
   *
   * @param accountId - The account to load.
   *
   * @returns Returns a promise to the {@link AccountResponse} object
   * with populated sequence number.
   */
  public async loadAccount(accountId: string): Promise<AccountResponse> {
    const res = await this.accounts().accountId(accountId).call();

    return new AccountResponse(res);
  }


}

export namespace HorizonServer {
  /**
   * Options for configuring connections to Horizon servers.
   */
  export interface Options {
    /** Allow connecting to http servers, default: `false`. This must be set to false in production deployments! You can also use {@link Config} class to set this globally. */
    allowHttp?: boolean;
    /** Allow set custom header `X-App-Name`, default: `undefined`. */
    appName?: string;
    /** Allow set custom header `X-App-Version`, default: `undefined`. */
    appVersion?: string;
    /** Allow set custom header `X-Auth-Token`, default: `undefined`. A redirect to another origin can receive this header. In the Fetch build, set `maxRedirects` on `server.httpClient.defaults` to strip it in Node, or `maxRedirects: 0` to refuse redirects. */
    authToken?: string;
    /** Additional headers for every request to the Horizon server. A redirect to another origin can receive these headers. In the Fetch build, set `maxRedirects` on `server.httpClient.defaults` to strip them in Node, or `maxRedirects: 0` to refuse redirects. */
    headers?: Record<string, string>;
  }

  export interface Timebounds {
    minTime: number;
    maxTime: number;
  }

  export interface SubmitTransactionOptions {
    skipMemoRequiredCheck?: boolean;
  }
}
