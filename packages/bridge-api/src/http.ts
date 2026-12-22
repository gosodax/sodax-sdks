import { BridgeApiError } from './errors.js';
import { rejectBigint } from './serialize.js';

type HttpMethod = 'GET' | 'POST';

type QueryValue = string | number | boolean | undefined;
type QueryParams = Record<string, QueryValue>;

/** Built once per client. */
export interface RequestContext {
  baseUrl: string;
  fetchImpl: typeof globalThis.fetch;
  defaultHeaders?: Record<string, string>;
  /** Deadline (ms) for the whole call, retries included. Omit for no timeout. */
  timeout?: number;
}

interface RequestSpec<T> {
  method: HttpMethod;
  /** Path params must already be `encodeURIComponent`-escaped. */
  path: string;
  /** `IBridgeApiV2` method name, used only for error context. */
  endpoint: string;
  query?: QueryParams;
  /** JSON-safe body — the bridge wire DTOs are fully string-typed, no bigint serialization needed. */
  body?: unknown;
  parse: (raw: unknown) => T;
  /**
   * Safe to replay. Mutations are not, except on an apiguard 503 (see {@link
   * API_KEY_VERIFICATION_UNAVAILABLE_MESSAGE}).
   */
  idempotent?: boolean;
}

const MAX_RETRIES = 2;

const MAX_ATTEMPTS = MAX_RETRIES + 1;

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

/**
 * The apiguard's 503 message for a key-verification outage. It rejects before the route handler runs, so even mutations
 * are safe to replay. Exact match: if the backend rewords it, the retry just stops.
 */
export const API_KEY_VERIFICATION_UNAVAILABLE_MESSAGE = 'API key verification is temporarily unavailable';

/** Scaled by attempt; the only retry that backs off. */
const API_GUARD_RETRY_DELAY_MS = 250;

function isApiGuardUnavailable(status: number, body: unknown): boolean {
  if (status !== 503 || typeof body !== 'object' || body === null) return false;
  return 'message' in body && body.message === API_KEY_VERIFICATION_UNAVAILABLE_MESSAGE;
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  // An already-aborted signal never fires `abort`, so without this the call would wait out the full delay.
  if (signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = (): void => {
      signal?.removeEventListener('abort', done);
      clearTimeout(id);
      resolve();
    };
    const id = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

const API_KEY_HEADER = 'x-api-key';

/** An empty string counts as unset: a set-but-empty env var must not send a blank credential. */
export function apiKeyHeader(apiKey: string | undefined): Record<string, string> {
  return apiKey ? { [API_KEY_HEADER]: apiKey } : {};
}

/**
 * Later sources win, ignoring case: `fetch` would join two casings of one name into a single invalid value. Keep in
 * step with the copies in `@sodax/swaps-api` and `@sodax/sdk`.
 */
export function mergeHeaders(...sources: Array<Record<string, string> | undefined>): Record<string, string> {
  const byName = new Map<string, [name: string, value: string]>();
  for (const source of sources) {
    for (const entry of Object.entries(source ?? {})) byName.set(entry[0].toLowerCase(), entry);
  }
  return Object.fromEntries(byName.values());
}

export function buildQuery(query: QueryParams | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function buildUrl(baseUrl: string, path: string, query?: QueryParams): string {
  // A loop, not `/\/+$/`, which backtracks polynomially on caller-supplied input.
  let end = baseUrl.length;
  while (end > 0 && baseUrl.codePointAt(end - 1) === 47 /* '/' */) end--;
  const base = baseUrl.slice(0, end);
  const rel = path.startsWith('/') ? path : `/${path}`;
  return `${base}${rel}${buildQuery(query)}`;
}

async function readBodySafe(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => undefined);
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text; // Not JSON: the raw text still carries the backend's message.
  }
}

/**
 * Sends one endpoint call and validates its JSON, throwing {@link BridgeApiError} on any failure. Retries idempotent
 * calls on transient failures, and any call on the apiguard 503.
 */
export async function request<T>(ctx: RequestContext, spec: RequestSpec<T>): Promise<T> {
  const url = buildUrl(ctx.baseUrl, spec.path, spec.query);
  const context = { endpoint: spec.endpoint, method: spec.method, path: spec.path };

  // Case-insensitive, so ours replaces a caller's `content-type` instead of being sent alongside it.
  const headers = mergeHeaders(
    ctx.defaultHeaders,
    spec.body === undefined ? undefined : { 'Content-Type': 'application/json' },
  );
  let bodyText: string | undefined;
  if (spec.body !== undefined) {
    bodyText = JSON.stringify(spec.body, rejectBigint);
  }

  // Shared across retries, so `timeout` bounds the whole call rather than each attempt.
  const controller = ctx.timeout === undefined ? undefined : new AbortController();
  const timeoutId = controller ? setTimeout(() => controller.abort(), ctx.timeout) : undefined;
  // Only our own controller can abort this signal.
  const timedOut = (): boolean => controller?.signal.aborted === true;
  const timeoutError = (cause?: unknown): BridgeApiError =>
    new BridgeApiError('TIMEOUT_ERROR', `${spec.endpoint} timed out after ${ctx.timeout}ms`, context, { cause });

  let lastError: BridgeApiError | undefined;

  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let response: Response;
      try {
        response = await ctx.fetchImpl(url, {
          method: spec.method,
          headers,
          body: bodyText,
          signal: controller?.signal,
        });
      } catch (cause) {
        if (timedOut()) throw timeoutError(cause);
        lastError = new BridgeApiError('NETWORK_ERROR', `Request to ${spec.endpoint} failed`, context, { cause });
        // A mutation may have reached the server before the failure, so never replay it here.
        if (spec.idempotent && attempt < MAX_ATTEMPTS) continue;
        throw lastError;
      }

      if (!response.ok) {
        const body = await readBodySafe(response);
        // The deadline can fire while the error body is read; that is a timeout, not an HTTP error.
        if (timedOut()) throw timeoutError();
        lastError = new BridgeApiError('HTTP_ERROR', `${spec.endpoint} responded with ${response.status}`, {
          ...context,
          status: response.status,
          body,
        });
        if (attempt < MAX_ATTEMPTS) {
          // Safe to replay for mutations too: rejected before the route handler ran.
          if (isApiGuardUnavailable(response.status, body)) {
            await sleep(API_GUARD_RETRY_DELAY_MS * attempt, controller?.signal);
            if (timedOut()) throw timeoutError();
            continue;
          }
          if (spec.idempotent && RETRYABLE_STATUS.has(response.status)) continue;
        }
        throw lastError;
      }

      let raw: unknown;
      try {
        raw = await response.json();
      } catch (cause) {
        // The deadline can fire while the body is read; that is a timeout, not a malformed body.
        if (timedOut()) throw timeoutError(cause);
        throw new BridgeApiError('PARSE_ERROR', `${spec.endpoint} returned a non-JSON body`, context, { cause });
      }

      try {
        return spec.parse(raw);
      } catch (cause) {
        throw new BridgeApiError('VALIDATION_ERROR', `${spec.endpoint} response failed validation`, {
          ...context,
          issues: cause,
        });
      }
    }

    // Unreachable, but the type checker cannot see that the loop always returns or throws.
    throw lastError ?? new BridgeApiError('NETWORK_ERROR', `${spec.endpoint} failed`, context);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
