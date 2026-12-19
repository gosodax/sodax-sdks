// SODAX: imports the fetch client directly; upstream picks axios or fetch through http-client/index.
import { create } from "../http-client/fetch-client.js";
import type { HttpClient } from "../http-client/types.js";

// SODAX: a fixed version string replaces the `__PACKAGE_VERSION__` build constant.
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
