import type { Result } from '@sodax/types';
import { hubReleaseTiming } from '../../../delivery/index.js';
import type { ConfigService } from '../../config/ConfigService.js';
import { resolveTimeoutMs } from '../../utils/resolveTimeoutMs.js';
import {
  getDeposit,
  notify,
  retryNotify,
  toHubReleaseId,
  waitForHubRelease,
  type DepositRecord,
  type HubRelease,
} from './MpcRelayApiService.js';
import { waitWhileNotifying } from './waitWhileNotifying.js';

/** Notify the relay of a hub tx releasing to an MPC relay chain; it has no hub watcher and learns of it only through `/notify`. */
export async function notifyRelayOfHubRelease(config: ConfigService, release: HubRelease): Promise<Result<void>> {
  const { dstChainKey, hubChainId, hubTxHash } = release;
  try {
    const { mpcRelayApiEndpoint } = config.getChainConfig(dstChainKey);
    await retryNotify(() => notify(mpcRelayApiEndpoint, hubChainId, hubTxHash, 'withdrawal'));
    return { ok: true, value: undefined };
  } catch (error) {
    // The hub has already burned the tokens; the hash is what a retry has to re-notify.
    return {
      ok: false,
      error: new Error(`mpc-relay: hub tx ${hubTxHash} was not notified — re-notify it to release`, { cause: error }),
    };
  }
}

/** Wait until a notified release is paid, re-notifying: the verifier waits on hub confirmations and may drop an early notify. */
export async function waitForPaidHubRelease(
  config: ConfigService,
  release: HubRelease,
  timeout?: number,
): Promise<Result<DepositRecord>> {
  const { dstChainKey, hubChainId, hubTxHash } = release;
  const { mpcRelayApiEndpoint, pollingConfig } = config.getChainConfig(dstChainKey);
  const { settlementFloorMs, renotifyIntervalMs } = hubReleaseTiming(dstChainKey);
  return waitWhileNotifying(
    { apiUrl: mpcRelayApiEndpoint, chainId: hubChainId, txHash: hubTxHash, type: 'withdrawal' },
    renotifyIntervalMs,
    () =>
      waitForHubRelease(mpcRelayApiEndpoint, release, {
        timeout: Math.max(resolveTimeoutMs(timeout, 0), settlementFloorMs),
        pollIntervalMs: pollingConfig.pollingIntervalMs,
      }),
  );
}

/** One read of a hub release's record, without notifying: a status read must not change anything. */
export async function readHubReleaseRecord(config: ConfigService, release: HubRelease): Promise<Result<DepositRecord>> {
  return getDeposit(config.getChainConfig(release.dstChainKey).mpcRelayApiEndpoint, toHubReleaseId(release));
}
