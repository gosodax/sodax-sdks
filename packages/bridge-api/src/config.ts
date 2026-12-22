export interface BridgeApiConfig {
  /** Host including any version prefix, e.g. `https://canary-api.sodax.com/v1`. */
  baseUrl: string;
  /**
   * Deadline in milliseconds for the whole call, retries included; expiry rejects with `TIMEOUT_ERROR`. Omit for none.
   */
  timeout?: number;
  /** Custom `fetch`; forward `init.signal`, which carries the timeout. Defaults to the global one. */
  fetch?: typeof globalThis.fetch;
  /** Extra headers merged over the defaults on every request. */
  headers?: Record<string, string>;
  /**
   * Sent as `x-api-key` on every request; an explicit `headers['x-api-key']` wins. For a key per call, construct
   * another client: instances are cheap and stateless.
   */
  apiKey?: string;
}
