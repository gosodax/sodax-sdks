import { create } from "../http-client/fetch-client.js";
import type { HttpClient } from "../http-client/types.js";

/** Upstream release this copy was taken from; sent as the client version header. */
export const version = "17.5.0";

export function createHttpClient(
  headers?: Record<string, string>,
  timeout?: number,
): HttpClient {
  return create({
    headers: {
      ...headers,
      "X-Client-Name": "js-stellar-sdk",
      "X-Client-Version": version,
    },
    timeout,
  });
}
