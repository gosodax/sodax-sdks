import { base64 } from '@scure/base';
import { ChainKeys, isNativeToken } from '@sodax/types';
import * as v from 'valibot';
import { sleep } from '../shared/utils/sleep.js';

// A node that is busy or restarting answers within seconds, so a view call is asked again, each wait half as long again.
const VIEW_ATTEMPTS = 12;
const VIEW_FIRST_WAIT_MS = 500;
const VIEW_WAIT_GROWTH = 1.5;
const STATUSES_WORTH_ANOTHER_TRY = [500, 503, 408];
const STATUSES_REFUSED = [429, 502];

const ViewAnswer = v.object({
  error: v.optional(v.unknown()),
  result: v.optional(v.object({ error: v.optional(v.unknown()), result: v.optional(v.array(v.number())) })),
});

class NodeUnavailable extends Error {}

const isWorthAnotherTry = (error: unknown): boolean =>
  error instanceof NodeUnavailable || /FetchError|Failed to fetch/.test(String(error));

async function postToNode(rpcUrl: string, body: string): Promise<unknown> {
  for (let attempt = 1, wait = VIEW_FIRST_WAIT_MS; ; attempt++, wait *= VIEW_WAIT_GROWTH) {
    try {
      const res = await fetch(rpcUrl, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
      if (STATUSES_WORTH_ANOTHER_TRY.includes(res.status)) throw new NodeUnavailable(`NEAR node: HTTP ${res.status}`);
      if (STATUSES_REFUSED.includes(res.status)) throw new Error(`NEAR node: HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (attempt === VIEW_ATTEMPTS || !isWorthAnotherTry(error)) throw error;
      await sleep(wait);
    }
  }
}

/** The value a contract's view method returns: parsed JSON, the raw text when it is no JSON, `undefined` when empty. */
export async function nearViewFunction(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const request = {
    method: 'query',
    params: {
      request_type: 'call_function',
      account_id: contractId,
      method_name: method,
      args_base64: base64.encode(new TextEncoder().encode(JSON.stringify(args))),
      finality: 'optimistic',
    },
    id: '1',
    jsonrpc: '2.0',
  };
  const answer = v.parse(ViewAnswer, await postToNode(rpcUrl, JSON.stringify(request)));
  if (answer.error !== undefined) throw new Error(`NEAR view ${contractId}.${method}: ${JSON.stringify(answer.error)}`);
  if (typeof answer.result?.error === 'string') {
    throw new Error(`NEAR view ${contractId}.${method}: ${answer.result.error}`);
  }
  const bytes = answer.result?.result;
  if (!bytes) throw new Error(`NEAR view ${contractId}.${method}: the node answered without a result`);
  if (bytes.length === 0) return undefined;
  const text = new TextDecoder().decode(Uint8Array.from(bytes));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * NEP-141 needs a one-time storage bond before an account can hold a token, so this gates every leg delivering a
 * token to NEAR. Always `true` for native NEAR.
 */
export async function isNearStorageRegistered(rpcUrl: string, token: string, accountId: string): Promise<boolean> {
  if (isNativeToken(ChainKeys.NEAR_MAINNET, token)) return true;
  return (await nearViewFunction(rpcUrl, token, 'storage_balance_of', { account_id: accountId })) != null;
}
