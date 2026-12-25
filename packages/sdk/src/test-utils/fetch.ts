// Test-only fetch doubles. They model just the parts of `Response` the SDK's HTTP code reads.
import { type Mock, vi } from 'vitest';

type OkResponse = { ok: true; status: 200; json: Mock };
type ErrorResponse = { ok: false; status: number; text: Mock };

/** A 200 response whose `json()` resolves to `data`. */
export const okResponse = (data: unknown): OkResponse => ({
  ok: true,
  status: 200,
  json: vi.fn().mockResolvedValue(data),
});

/** A non-2xx response whose `text()` resolves to `text`. */
export const httpErrorResponse = (status: number, text = ''): ErrorResponse => ({
  ok: false,
  status,
  text: vi.fn().mockResolvedValue(text),
});

/** A non-2xx response whose body is `body` serialized as JSON. */
export const jsonErrorResponse = (status: number, body: unknown): ErrorResponse =>
  httpErrorResponse(status, JSON.stringify(body));

/** A fetch that never settles until its signal aborts; without a signal it fails fast instead of hanging the test. */
export const abortingFetch = <T = never>(_url: unknown, init?: { signal?: AbortSignal | null }): Promise<T> =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      reject(new Error('abortingFetch: the request was sent without an AbortSignal'));
      return;
    }
    const abort = () => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      reject(error);
    };
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort);
  });

/** Stubs the global `fetch`. The shared vitest setup removes the stub after each file. */
export function stubFetch(): Mock {
  const mockFetch = vi.fn();
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}
