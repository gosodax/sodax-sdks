/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Buffer } from 'buffer';
import type { Address } from '../address/Address.js';

type ContractStatus = 'active' | 'uninitialized' | 'frozen';

/**
 * The toncenter v2 JSON-RPC calls a wallet transfer needs. Upstream's client also caches, validates with zod
 * and goes through axios; this one uses `fetch` and checks only the fields it reads.
 */
export class TonClient {
  readonly endpoint: string;
  private readonly apiKey?: string;
  private readonly timeout: number;

  constructor(parameters: { endpoint: string; apiKey?: string; timeout?: number }) {
    this.endpoint = parameters.endpoint;
    this.apiKey = parameters.apiKey;
    this.timeout = parameters.timeout || 30000;
  }

  /** The account's status, as `getAddressInformation` reports it. */
  async getContractStatus(address: Address): Promise<ContractStatus> {
    const info = await this.call('getAddressInformation', { address: address.toString() });
    const state = isRecord(info) ? info.state : undefined;
    if (state !== 'active' && state !== 'uninitialized' && state !== 'frozen') {
      throw Error('Unsupported state');
    }
    return state;
  }

  /** Runs a get method with no arguments and returns its first stack entry as an integer. */
  async runMethodNumber(address: Address, name: string): Promise<number> {
    const res = await this.call('runGetMethod', { address: address.toString(), method: name, stack: [] });
    if (!isRecord(res) || res.exit_code !== 0) {
      throw Error(`Unable to execute get method. Got exit_code: ${isRecord(res) ? res.exit_code : undefined}`);
    }
    const top = Array.isArray(res.stack) ? res.stack[0] : undefined;
    if (!Array.isArray(top) || top[0] !== 'num' || typeof top[1] !== 'string') {
      throw Error('Not a number');
    }
    const value = top[1];
    return Number(value.startsWith('-') ? -BigInt(value.slice(1)) : BigInt(value));
  }

  async sendFile(src: Buffer): Promise<void> {
    await this.call('sendBoc', { boc: src.toString('base64') });
  }

  private async call(method: string, params: Record<string, unknown>): Promise<unknown> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: '1', jsonrpc: '2.0', method, params }),
      signal: AbortSignal.timeout(this.timeout),
    });
    const body: unknown = await res.json().catch(() => undefined);
    if (res.status !== 200 || !isRecord(body) || body.ok !== true) {
      throw Error(`Received error: ${JSON.stringify(body)}`);
    }
    return body.result;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
