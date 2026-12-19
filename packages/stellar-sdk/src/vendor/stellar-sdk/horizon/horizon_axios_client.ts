// SODAX: imports the fetch client directly; upstream picks axios or fetch through http-client/index.
import { create } from "../http-client/fetch-client.js";
import { type HttpClient, type HttpResponseHeaders } from "../http-client/types.js";

// SODAX: a fixed version string replaces the `__PACKAGE_VERSION__` build constant.
export const version = "17.5.0";

export interface ServerTime {
  serverTime: number;
  localTimeRecorded: number;
}

/**
 * keep a local map of server times
 * (export this purely for testing purposes)
 *
 * each entry will map the server domain to the last-known time and the local
 * time it was recorded, ex:
 *
 * @example
 * ```ts
 * "horizon-testnet.stellar.org": {
 *   serverTime: 1552513039,
 *   localTimeRecorded: 1552513052
 * }
 * ```
 *
 * @defaultValue `{}`
 */
export const SERVER_TIME_MAP: Record<string, ServerTime> = {};

function toSeconds(ms: number): number {
  return Math.floor(ms / 1000);
}

// SODAX: removed the unused `getCurrentServerTime` after this function.
export function createHttpClient(headers?: Record<string, string>): HttpClient {
  const httpClient = create({
    headers: {
      ...headers,
      "X-Client-Name": "js-stellar-sdk",
      "X-Client-Version": version,
    },
  });

  httpClient.interceptors.response.use((response) => {
    const responeUrl = response.config.url;
    if (!responeUrl) {
      return response;
    }

    const url = new URL(responeUrl);
    const port = url.port;
    const hostname = port ? `${url.hostname}:${port}` : url.hostname;
    let serverTime = 0;
    if (response.headers instanceof Headers) {
      const dateHeader = response.headers.get("date");
      if (dateHeader) {
        serverTime = toSeconds(Date.parse(dateHeader));
      }
    } else if (
      typeof response.headers === "object" &&
      "date" in response.headers
    ) {
      const responseHeader = response.headers as HttpResponseHeaders; // Cast response.headers to the correct type
      if (typeof responseHeader.date === "string") {
        serverTime = toSeconds(Date.parse(responseHeader.date));
      }
    }
    const localTimeRecorded = toSeconds(new Date().getTime());

    if (!Number.isNaN(serverTime)) {
      SERVER_TIME_MAP[hostname] = {
        serverTime,
        localTimeRecorded,
      };
    }
    return response;
  });

  return httpClient;
}

