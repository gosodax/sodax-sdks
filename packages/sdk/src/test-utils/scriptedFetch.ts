// Test-only: a `fetch` that answers from a script and keeps what was sent, for tests that replay recorded requests.
import { vi } from 'vitest';

/** One request as the tests record it. `afterMs` is the time since {@link serve} was called. */
export type Sent = { method: string; url: string; body?: unknown; afterMs: number };

export type Reply = { status: number; json?: unknown } | { fails: string };

/** Stubs the global `fetch` with `reply` and returns the list each request is appended to. */
export function serve(reply: (sent: Sent, nth: number) => Reply): Sent[] {
  const sent: Sent[] = [];
  const startedAt = Date.now();
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const body = typeof init?.body === 'string' ? withoutRpcId(JSON.parse(init.body)) : undefined;
    const request: Sent = { method, url, ...(body !== undefined && { body }), afterMs: Date.now() - startedAt };
    sent.push(request);
    const answer = reply(request, sent.length);
    if ('fails' in answer) throw new TypeError(answer.fails);
    return new Response(JSON.stringify(answer.json ?? {}), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  });
  return sent;
}

/** A JSON-RPC `id` is a counter shared by every request of the process, so it is left out of what is recorded. */
function withoutRpcId(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('jsonrpc' in body) || !('id' in body)) return body;
  const { id: _id, ...rest } = body;
  return rest;
}
