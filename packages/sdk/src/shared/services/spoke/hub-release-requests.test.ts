import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAIN_KEYS, MpcRelayChainMap, type MpcRelayChainKey } from '@sodax/types';
import { pad, toEventSelector, toHex, type TransactionReceipt } from 'viem';
import { Sodax } from '../../../Sodax.js';
import type { HubRelease } from '../mpcRelay/MpcRelayApiService.js';
import { serve, type Reply, type Sent } from '../../../test-utils/scriptedFetch.js';
import fixture from './hub-release-requests.fixture.json' with { type: 'json' };
import { chains, features } from '../../../all.js';

/**
 * Replays the hub release of every MPC relay chain against scripted relay replies and compares the requests sent,
 * their timing and the answer with the recording (see `recordedFrom` in the fixture). The relay learns of a release
 * only through these requests, so a changed row is a release that may not be paid.
 */
const sodax = new Sodax({ chains, features });
const spoke = sodax.spoke;

const HUB_TX = '0xAAAA000000000000000000000000000000000000000000000000000000000001';
const PAYOUT_TX = 'payout-tx-hash';
const LOG_INDEX = 7;
const chainKeys = CHAIN_KEYS.filter((chainKey): chainKey is MpcRelayChainKey => chainKey in MpcRelayChainMap);

const accepted: Reply = { status: 200, json: { accepted: true } };
const unpaid: Reply = { status: 200, json: { status: 'pending', txs: {} } };
const paid: Reply = {
  status: 200,
  json: { status: 'pending', txs: { release: { chain: 'x', hash: PAYOUT_TX, ts: 1 } } },
};
const isNotify = (sent: Sent): boolean => sent.url.endsWith('/notify');

const releaseTo = (dstChainKey: MpcRelayChainKey): HubRelease => ({
  dstChainKey,
  hubChainId: String(sodax.hubProvider.chainConfig.chain.chainId),
  hubTxHash: HUB_TX,
  logIndex: LOG_INDEX,
});

/** A hub receipt with one release to `dstChainKey`. */
function stubHubReceipt(dstChainKey: MpcRelayChainKey): void {
  const log = {
    address: sodax.hubProvider.chainConfig.addresses.assetManager,
    logIndex: LOG_INDEX,
    topics: [
      toEventSelector('BridgeRequest(uint256,bytes,bytes)'),
      pad(toHex(MpcRelayChainMap[dstChainKey].chainId), { size: 32 }),
    ],
    data: '0x',
  };
  vi.spyOn(sodax.hubProvider.publicClient, 'waitForTransactionReceipt').mockResolvedValue(
    // Only `status` and `logs` are read; a full receipt carries block data the test has no use for.
    { status: 'success', logs: [log] } as unknown as TransactionReceipt,
  );
}

/** What a failed result says, without the stack. */
function plain(result: unknown): unknown {
  return JSON.parse(
    JSON.stringify(result, (_key, value) =>
      value instanceof Error ? { message: value.message, cause: value.cause } : value,
    ),
  );
}

/** A long wait as counts and times instead of every request. */
function summary(sent: Sent[]) {
  const polls = sent.filter(request => !isNotify(request));
  const notifies = sent.filter(isNotify);
  return {
    polls: polls.length,
    firstPoll: polls[0],
    lastPollAfterMs: polls.at(-1)?.afterMs,
    notifies: notifies.length,
    firstNotify: notifies[0],
    lastNotifyAfterMs: notifies.at(-1)?.afterMs,
  };
}

async function settled<T>(work: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return work;
}

type Scenario = (chainKey: MpcRelayChainKey) => Promise<unknown>;

const scenarios: Record<keyof (typeof fixture.releases)[MpcRelayChainKey], Scenario> = {
  'submit: the relay accepts the notice': async chainKey => {
    stubHubReceipt(chainKey);
    const sent = serve(() => accepted);
    const outcome = await settled(spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: chainKey }));
    return { sent, outcome: plain(outcome) };
  },
  'submit: the relay fails twice, then accepts': async chainKey => {
    stubHubReceipt(chainKey);
    const sent = serve((_sent, nth) => (nth <= 2 ? { status: 500, json: { error: 'busy' } } : accepted));
    const outcome = await settled(spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: chainKey }));
    return { sent, outcome: plain(outcome) };
  },
  'submit: the relay refuses the notice': async chainKey => {
    stubHubReceipt(chainKey);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sent = serve(() => ({ status: 200, json: { accepted: false, error: 'unknown tx' } }));
    const outcome = await settled(spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: chainKey }));
    return { sent, outcome: plain(outcome) };
  },
  'submit: the relay cannot be reached': async chainKey => {
    stubHubReceipt(chainKey);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sent = serve(() => ({ fails: 'fetch failed' }));
    const outcome = await settled(spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: chainKey }));
    return { sent, outcome: plain(outcome) };
  },
  'wait: the release is already paid': async chainKey => {
    const sent = serve(() => paid);
    const outcome = await settled(spoke.waitForHubRelease({ release: releaseTo(chainKey) }));
    return { sent, outcome: plain(outcome) };
  },
  'wait: the release is paid after 70 seconds': async chainKey => {
    const sent = serve(request => (isNotify(request) ? accepted : request.afterMs >= 70_000 ? paid : unpaid));
    const outcome = await settled(spoke.waitForHubRelease({ release: releaseTo(chainKey), timeout: 1_000 }));
    return { sent, outcome: plain(outcome) };
  },
  'wait: the relay answers 500 for 20 seconds, then the release is paid': async chainKey => {
    const sent = serve(request =>
      request.afterMs < 20_000 ? { status: 500, json: { error: 'busy' } } : isNotify(request) ? accepted : paid,
    );
    const outcome = await settled(spoke.waitForHubRelease({ release: releaseTo(chainKey) }));
    return { sent, outcome: plain(outcome) };
  },
  'wait: the release is never paid, with a timeout below the floor': async chainKey => {
    const sent = serve(request => (isNotify(request) ? accepted : unpaid));
    const outcome = await settled(spoke.waitForHubRelease({ release: releaseTo(chainKey), timeout: 1_000 }));
    return { ...summary(sent), outcome: plain(outcome) };
  },
  'wait: the release is never paid, with a timeout of 20 minutes': async chainKey => {
    const sent = serve(request => (isNotify(request) ? accepted : unpaid));
    const outcome = await settled(spoke.waitForHubRelease({ release: releaseTo(chainKey), timeout: 1_200_000 }));
    return { ...summary(sent), outcome: plain(outcome) };
  },
  'read: the record of a paid release': async chainKey => {
    const sent = serve(() => paid);
    const outcome = await settled(spoke.getHubReleaseRecord(releaseTo(chainKey)));
    return { sent, outcome: plain(outcome) };
  },
  'read: the relay does not know the release': async chainKey => {
    const sent = serve(() => ({ status: 404, json: { error: 'not found' } }));
    const outcome = await settled(spoke.getHubReleaseRecord(releaseTo(chainKey)));
    return { sent, outcome: plain(outcome) };
  },
};

describe('a hub release sends the recorded requests to the MPC relay and gives the recorded answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('covers every MPC relay chain and no other', () => {
    expect(Object.keys(fixture.releases).sort()).toEqual([...chainKeys].sort());
    expect(Object.keys(MpcRelayChainMap).sort()).toEqual([...chainKeys].sort());
  });

  for (const chainKey of chainKeys) {
    it(`${chainKey}: covers every recorded scenario and no other`, () => {
      expect(Object.keys(scenarios)).toEqual(Object.keys(fixture.releases[chainKey]));
    });

    for (const [name, scenario] of Object.entries(scenarios)) {
      it(`${chainKey}: ${name}`, async () => {
        const recorded: Record<string, unknown> = fixture.releases[chainKey];
        expect(await scenario(chainKey)).toEqual(recorded[name]);
      });
    }
  }
});
