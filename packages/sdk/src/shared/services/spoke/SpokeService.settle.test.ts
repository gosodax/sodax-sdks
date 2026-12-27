/**
 * Tests for `SpokeService.settle` — the single settlement seam feature services call after a
 * `create*Intent`.
 *
 * What matters here is that the per-chain-family mechanics stay behind one signature: an intent-relay
 * chain verifies then relays, Bitcoin borrow/withdraw relays on demand under a derived poll id, and
 * Tron polls the MPC relay's deposit/withdrawal record without touching the intent relay at all. A
 * regression in this dispatch is invisible in the feature services, which is the point of the seam.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MpcRelayChainMap, type Hex, type MpcRelayChainKey, type SpokeChainKey } from '@sodax/types';
import { encodeAbiParameters, pad, toEventSelector, toHex, toRlp, type TransactionReceipt } from 'viem';
import { Sodax } from '../../entities/Sodax.js';
import { stubFetch } from '../../../test-utils/fetch.js';
import * as IntentRelayApiService from '../intentRelay/IntentRelayApiService.js';
import type { HubRelease } from '../mpcRelay/MpcRelayApiService.js';

const sodax = new Sodax();
const spoke = sodax.spoke;

const ARBITRUM = '0xa4b1.arbitrum' satisfies SpokeChainKey;
const BITCOIN = 'bitcoin' satisfies SpokeChainKey;
const TRON = 'tron' satisfies SpokeChainKey;

/** Chains that must keep riding the intent relay, whatever the MPC list grows to. */
const INTENT_ONLY: SpokeChainKey[] = [ARBITRUM, BITCOIN];

const SRC_TX = '0xaaaa000000000000000000000000000000000000000000000000000000000001';
const DST_TX = '0xbbbb000000000000000000000000000000000000000000000000000000000002';
const RELAY_DATA = {
  address: '0x1111111111111111111111111111111111111111' as Hex,
  payload: '0xdeadbeef' as Hex,
};

/** Only the fields `settle` reads; the relay returns a much larger packet. */
const packet = (dstTxHash: string) =>
  ({ ok: true as const, value: { dst_tx_hash: dstTxHash } }) as unknown as Awaited<
    ReturnType<typeof IntentRelayApiService.relayTxAndWaitPacket>
  >;

function stubRelay(result = packet(DST_TX)) {
  return vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket').mockResolvedValue(result);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SpokeService.settle — intent-relay chains', () => {
  it('verifies the source tx, relays it, and returns both hashes', async () => {
    const verify = vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const relay = stubRelay();

    const result = await spoke.settle({
      chainKey: ARBITRUM,
      tx: SRC_TX,
      direction: 'inbound',
      relayData: RELAY_DATA,
      timeout: 1_000,
    });

    expect(verify).toHaveBeenCalledWith({ txHash: SRC_TX, chainKey: ARBITRUM });
    expect(relay).toHaveBeenCalledWith(
      expect.objectContaining({ srcTxHash: SRC_TX, data: RELAY_DATA, chainKey: ARBITRUM, timeout: 1_000 }),
    );
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: DST_TX } });
  });

  it('reports a source tx that never landed as a verification failure, without relaying', async () => {
    const cause = new Error('TRANSACTION_VERIFICATION_FAILED');
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: false, error: cause });
    const relay = stubRelay();

    const result = await spoke.settle({
      chainKey: ARBITRUM,
      tx: SRC_TX,
      direction: 'inbound',
      relayData: RELAY_DATA,
    });

    expect(relay).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: { phase: 'verification', cause } });
  });

  it('reports a relay that never delivered, or threw, as a relay failure rather than rejecting', async () => {
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const params = { chainKey: ARBITRUM, tx: SRC_TX, direction: 'inbound', relayData: RELAY_DATA } as const;
    const cause = new Error('RELAY_TIMEOUT');
    const thrown = new Error('boom');
    vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket')
      .mockResolvedValueOnce({ ok: false, error: cause })
      .mockRejectedValueOnce(thrown);

    expect(await spoke.settle(params)).toEqual({ ok: false, error: { phase: 'relay', cause } });
    expect(await spoke.settle(params)).toEqual({ ok: false, error: { phase: 'relay', cause: thrown } });
  });
});

describe('SpokeService.settle — Bitcoin on-demand outbound', () => {
  // Bitcoin borrow/withdraw have no broadcast tx: the "tx" is the signed payload the relay submits.
  const signedPayload = JSON.stringify({ payload_hex: '0xabcdef', signature: 'sig', public_key: 'pk' });

  it('submits the signed payload on demand and reports the derived poll id as the source hash', async () => {
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const relay = stubRelay();
    const identity = spoke.bitcoin.getOnDemandRelayIdentity(signedPayload);

    const result = await spoke.settle({
      chainKey: BITCOIN,
      tx: signedPayload,
      direction: 'outbound',
      relayData: RELAY_DATA,
    });

    expect(relay).toHaveBeenCalledWith(
      expect.objectContaining({ srcTxHash: 'withdraw', pollTxHash: identity.pollTxHash, data: identity.data }),
    );
    expect(result).toEqual({
      ok: true,
      value: { srcChainTxHash: identity.pollTxHash, dstChainTxHash: DST_TX },
    });
  });

  it('keeps the real spoke tx hash for an inbound Bitcoin deposit', async () => {
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const relay = stubRelay();

    const result = await spoke.settle({
      chainKey: BITCOIN,
      tx: SRC_TX,
      direction: 'inbound',
      relayData: RELAY_DATA,
    });

    expect(relay).toHaveBeenCalledWith(expect.objectContaining({ srcTxHash: SRC_TX, pollTxHash: undefined }));
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: DST_TX } });
  });
});

describe('SpokeService.settle — Tron MPC relay', () => {
  const HUB_MINT = '0xcccc000000000000000000000000000000000000000000000000000000000003';
  const RELEASE = '0xdddd000000000000000000000000000000000000000000000000000000000004';
  const TRACKING_ID = '0xeeee000000000000000000000000000000000000000000000000000000000005' as Hex;

  const depositRecord = (txs: Record<string, { chain: string; hash: string; ts: number }>) =>
    // A minimal record: settle reads only `txs`, so the rest of DepositRecord is left out.
    ({ ok: true as const, value: { depositId: 'id', status: 'minted', createdAt: 0, txs } }) as unknown as Awaited<
      ReturnType<typeof spoke.tron.waitForDeposit>
    >;

  const withdrawalRecord = (txs: Record<string, { chain: string; hash: string; ts: number }>) =>
    // A minimal record: settle reads only `txs`, so the rest of WithdrawalRecord is left out.
    ({ ok: true as const, value: { trackingId: TRACKING_ID, status: 'released', txs } }) as unknown as Awaited<
      ReturnType<typeof spoke.tron.waitForWithdrawal>
    >;

  it('polls the deposit record for an inbound deposit and never touches the intent relay', async () => {
    const relay = stubRelay();
    const verify = vi.spyOn(spoke, 'verifyTxHash');
    const waitForDeposit = vi
      .spyOn(spoke.tron, 'waitForDeposit')
      .mockResolvedValue(depositRecord({ hubMint: { chain: 'sonic', hash: HUB_MINT, ts: 0 } }));

    const result = await spoke.settle({
      chainKey: TRON,
      tx: SRC_TX,
      direction: 'inbound',
      relayData: RELAY_DATA,
      timeout: 90_000,
    });

    // The caller's budget governs the wait, not the chain's default polling window.
    expect(waitForDeposit).toHaveBeenCalledWith(SRC_TX, 90_000);
    expect(relay).not.toHaveBeenCalled();
    // The deposit was broadcast and notified by the spoke service; there is nothing left to verify.
    expect(verify).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: HUB_MINT } });
  });

  it('polls the withdrawal record for an outbound borrow/withdraw, keyed by the tracking id', async () => {
    const relay = stubRelay();
    const waitForWithdrawal = vi
      .spyOn(spoke.tron, 'waitForWithdrawal')
      .mockResolvedValue(withdrawalRecord({ release: { chain: 'tron', hash: RELEASE, ts: 0 } }));

    const result = await spoke.settle({
      chainKey: TRON,
      tx: TRACKING_ID,
      direction: 'outbound',
      relayData: RELAY_DATA,
      timeout: 90_000,
    });

    expect(waitForWithdrawal).toHaveBeenCalledWith(TRACKING_ID, 90_000, 'released');
    expect(relay).not.toHaveBeenCalled();
    // A withdraw-auth has no Tron tx: the tracking id must not pose as one.
    expect(result).toEqual({ ok: true, value: { trackingId: TRACKING_ID, dstChainTxHash: RELEASE } });
  });

  // Callers hand `dstChainTxHash` on as the hub (or release) tx, so the source id must never stand in for it.
  it('maps an MPC relay failure, or a record without its hub mint or release tx, onto the relay phase', async () => {
    const cause = new Error('mpc-relay: deposit failed');
    vi.spyOn(spoke.tron, 'waitForDeposit')
      .mockResolvedValueOnce({ ok: false, error: cause })
      .mockResolvedValueOnce(depositRecord({}));
    expect(await spoke.settle({ chainKey: TRON, tx: SRC_TX, direction: 'inbound', relayData: RELAY_DATA })).toEqual({
      ok: false,
      error: { phase: 'relay', cause },
    });

    vi.spyOn(spoke.tron, 'waitForWithdrawal').mockResolvedValue(withdrawalRecord({}));

    expect(await spoke.settle({ chainKey: TRON, tx: SRC_TX, direction: 'inbound', relayData: RELAY_DATA })).toEqual({
      ok: false,
      error: { phase: 'relay', cause: new Error(`mpc-relay: deposit ${SRC_TX} settled without a hub mint tx`) },
    });

    const result = await spoke.settle({
      chainKey: TRON,
      tx: TRACKING_ID,
      direction: 'outbound',
      relayData: RELAY_DATA,
    });

    expect(result).toEqual({
      ok: false,
      error: {
        phase: 'relay',
        cause: new Error(`mpc-relay: withdrawal ${TRACKING_ID} settled without a release tx`),
      },
    });
  });

  it('routes every chain listed as MPC-relay away from the intent relay', async () => {
    // The dispatch is driven by MpcRelayChainMap membership, not by naming Tron — so a chain added
    // to that map settles through its relay service with no feature-code change. Adding a chain to
    // the map without a service here fails this test rather than silently hitting the live relay.
    const services: Record<MpcRelayChainKey, { waitForDeposit: (tx: string, timeout?: number) => unknown }> = {
      tron: spoke.tron,
      xrp: spoke.xrp,
      monad: spoke.monad,
      ton: spoke.ton,
      zcash: spoke.zcash,
      cardano: spoke.cardano,
      'bitcoin-mpc': spoke.bitcoinMpc,
    };
    const relay = stubRelay();
    const spies = Object.values(services).map(service =>
      vi
        .spyOn(service, 'waitForDeposit')
        .mockResolvedValue(depositRecord({ hubMint: { chain: 'sonic', hash: HUB_MINT, ts: 0 } })),
    );

    for (const chainKey of Object.keys(MpcRelayChainMap) as MpcRelayChainKey[]) {
      expect(services[chainKey], `no MPC relay service wired for ${chainKey}`).toBeDefined();
      for (const spy of spies) spy.mockClear();
      const result = await spoke.settle({ chainKey, tx: SRC_TX, direction: 'inbound', relayData: RELAY_DATA });
      expect(result.ok, `${chainKey} did not settle through its MPC relay service`).toBe(true);
      // Every service returns the same record, so only the call itself proves which one settled.
      for (const [key, service] of Object.entries(services)) {
        expect(service.waitForDeposit, `${chainKey} settled through ${key}`).toHaveBeenCalledTimes(
          key === chainKey ? 1 : 0,
        );
      }
      expect(services[chainKey].waitForDeposit).toHaveBeenCalledWith(SRC_TX, undefined);
    }

    expect(relay).not.toHaveBeenCalled();
    expect(INTENT_ONLY.every(key => !(key in MpcRelayChainMap))).toBe(true);
  });
});

/**
 * Each leg is driven by the relay of the spoke on it: Tron legs by the MPC relay, every other spoke's by
 * the intent relay. Neither relay watches the hub, so a hub tx that no relay delivered itself — the
 * user's own, or one the MPC relay produced — has its outbound leg driven from here.
 */
describe('SpokeService.settle — destination legs', () => {
  const HUB_TX = '0x9999000000000000000000000000000000000000000000000000000000000009' as Hex;
  const PAYOUT = '0x7777000000000000000000000000000000000000000000000000000000000007';
  const TRACKING_ID = '0xeeee000000000000000000000000000000000000000000000000000000000005' as Hex;
  const SONIC = sodax.hubProvider.chainConfig.chain.key;
  const ASSET_MANAGER = sodax.hubProvider.chainConfig.addresses.assetManager;
  const BRIDGE_REQUEST = toEventSelector('BridgeRequest(uint256,bytes,bytes)');
  const chainTopic = (chainId: bigint) => pad(toHex(chainId), { size: 32 });
  const TRON_TOPIC = chainTopic(MpcRelayChainMap[TRON].chainId);

  const bridgeRequest = (logIndex: number, dstTopic: Hex = TRON_TOPIC, address: string = ASSET_MANAGER) => ({
    address,
    logIndex,
    topics: [BRIDGE_REQUEST, dstTopic],
  });

  const ALICE = pad('0xa11ce00000000000000000000000000000000001', { size: 32 });
  const BOB = pad('0xb0b0000000000000000000000000000000000002', { size: 32 });
  /** A Tron `BridgeRequest` whose data carries the RLP transfer `[token, from, to, amount, data]` the hub emits. */
  const payoutLog = (logIndex: number, recipient: Hex, amount: bigint) => {
    const amountHex = toHex(amount);
    const transfer = toRlp([
      '0x0066000000000000000000000000000000000001',
      ASSET_MANAGER,
      recipient,
      amountHex.length % 2 ? `0x0${amountHex.slice(2)}` : amountHex,
      '0x',
    ]);
    const data = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], [recipient, transfer]);
    return { ...bridgeRequest(logIndex), data };
  };

  function stubHubReceipt(logs: Array<ReturnType<typeof bridgeRequest> & { data?: Hex }>, status = 'success') {
    return (
      vi
        .spyOn(sodax.hubProvider.publicClient, 'waitForTransactionReceipt')
        // Only `status` and `logs` are read; a full receipt carries block data the test has no use for.
        .mockResolvedValue({ status, logs } as unknown as TransactionReceipt)
    );
  }

  function stubRelease() {
    vi.spyOn(spoke.tron, 'submitHubRelease').mockResolvedValue({ ok: true, value: undefined });
    return vi.spyOn(spoke.tron, 'waitForHubRelease').mockResolvedValue({
      ok: true,
      value: {
        depositId: 'id',
        status: 'pending',
        createdAt: 0,
        txs: { release: { chain: 'tron', hash: PAYOUT, ts: 0 } },
      },
    });
  }

  it('releases a hub tx to Tron through the MPC relay, keyed by its BridgeRequest log', async () => {
    const relay = stubRelay();
    stubHubReceipt([bridgeRequest(1, chainTopic(42161n)), bridgeRequest(4)]);
    const release = stubRelease();

    const result = await spoke.settle({
      chainKey: SONIC,
      tx: HUB_TX,
      direction: 'outbound',
      relayData: RELAY_DATA,
      timeout: 1_000,
      dstChainKey: TRON,
    });

    const ref = { dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 4 };
    expect(spoke.tron.submitHubRelease).toHaveBeenCalledWith(ref);
    expect(release).toHaveBeenCalledWith(ref, 1_000);
    expect(relay).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: HUB_TX, dstChainTxHash: PAYOUT } });
  });

  it('releases the intent relay hub delivery to Tron, keeping the spoke tx as the source', async () => {
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    stubRelay(packet(HUB_TX));
    const receipt = stubHubReceipt([bridgeRequest(0)]);
    const release = stubRelease();

    const result = await spoke.settle({
      chainKey: ARBITRUM,
      tx: SRC_TX,
      direction: 'outbound',
      relayData: RELAY_DATA,
      dstChainKey: TRON,
    });

    expect(receipt).toHaveBeenCalledWith({ hash: HUB_TX });
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ hubTxHash: HUB_TX, logIndex: 0 }), undefined);
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: PAYOUT } });
  });

  it('submits the hub tx of a Tron withdraw-auth to the intent relay when it pays out elsewhere', async () => {
    const waitForWithdrawal = vi.spyOn(spoke.tron, 'waitForWithdrawal').mockResolvedValue({
      ok: true,
      value: { trackingId: TRACKING_ID, status: 'burned', txs: { burn: { chain: 'sonic', hash: HUB_TX, ts: 0 } } },
    });
    const relay = stubRelay(packet(PAYOUT));

    const result = await spoke.settle({
      chainKey: TRON,
      tx: TRACKING_ID,
      direction: 'outbound',
      relayData: RELAY_DATA,
      dstChainKey: ARBITRUM,
    });

    // Nothing is released on Tron, so the wait ends at the hub tx instead of timing out on `released`.
    expect(waitForWithdrawal).toHaveBeenCalledWith(TRACKING_ID, undefined, 'burned');
    expect(relay).toHaveBeenCalledWith(expect.objectContaining({ srcTxHash: HUB_TX, chainKey: SONIC }));
    expect(result).toEqual({ ok: true, value: { trackingId: TRACKING_ID, dstChainTxHash: PAYOUT } });
  });

  it('ends a Tron withdraw-auth to the hub at its hub tx, relaying nothing', async () => {
    vi.spyOn(spoke.tron, 'waitForWithdrawal').mockResolvedValue({
      ok: true,
      value: { trackingId: TRACKING_ID, status: 'burned', txs: { burn: { chain: 'sonic', hash: HUB_TX, ts: 0 } } },
    });
    const relay = stubRelay();

    const result = await spoke.settle({
      chainKey: TRON,
      tx: TRACKING_ID,
      direction: 'outbound',
      relayData: RELAY_DATA,
      dstChainKey: SONIC,
    });

    expect(spoke.tron.waitForWithdrawal).toHaveBeenCalledWith(TRACKING_ID, undefined, 'burned');
    expect(relay).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, value: { trackingId: TRACKING_ID, dstChainTxHash: HUB_TX } });
  });

  it('releases an inbound Tron-to-Tron deposit from its hub mint', async () => {
    vi.spyOn(spoke.tron, 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: {
        depositId: 'id',
        status: 'minted',
        createdAt: 0,
        txs: { hubMint: { chain: 'sonic', hash: HUB_TX, ts: 0 } },
      },
    });
    stubHubReceipt([bridgeRequest(0)]);
    const release = stubRelease();
    const result = await spoke.settle({
      chainKey: TRON,
      tx: SRC_TX,
      direction: 'inbound',
      dstChainKey: TRON,
      relayData: RELAY_DATA,
    });
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ hubTxHash: HUB_TX, dstChainKey: TRON }), undefined);
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: PAYOUT } });
  });

  it('submits the hub mint of a Tron deposit to the intent relay when it pays out elsewhere', async () => {
    vi.spyOn(spoke.tron, 'waitForDeposit').mockResolvedValue({
      ok: true,
      value: {
        depositId: 'id',
        status: 'minted',
        createdAt: 0,
        txs: { hubMint: { chain: 'sonic', hash: HUB_TX, ts: 0 } },
      },
    });
    const relay = stubRelay(packet(PAYOUT));

    const result = await spoke.settle({
      chainKey: TRON,
      tx: SRC_TX,
      direction: 'inbound',
      relayData: RELAY_DATA,
      dstChainKey: ARBITRUM,
    });

    expect(relay).toHaveBeenCalledWith(expect.objectContaining({ srcTxHash: HUB_TX, chainKey: SONIC }));
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: PAYOUT } });
  });

  it('leaves an intent-relay spoke to intent-relay spoke action to the intent relay alone', async () => {
    vi.spyOn(spoke, 'verifyTxHash').mockResolvedValue({ ok: true, value: true });
    const relay = stubRelay(packet(HUB_TX));
    const receipt = stubHubReceipt([]);

    const result = await spoke.settle({
      chainKey: ARBITRUM,
      tx: SRC_TX,
      direction: 'outbound',
      relayData: RELAY_DATA,
      dstChainKey: '0x2105.base',
    });

    // The intent relay carries its own hub delivery on to the next hop.
    expect(relay).toHaveBeenCalledTimes(1);
    expect(receipt).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, value: { srcChainTxHash: SRC_TX, dstChainTxHash: HUB_TX } });
  });

  it('refuses to track a hub tx with no BridgeRequest to Tron, or two, notifying nothing', async () => {
    const release = stubRelease();
    for (const [label, logs] of [
      ['no BridgeRequest to Tron', [bridgeRequest(2, chainTopic(42161n))]],
      ['two BridgeRequests to Tron', [bridgeRequest(1), bridgeRequest(2)]],
    ] as const) {
      stubHubReceipt([...logs]);

      const result = await spoke.settle({
        chainKey: SONIC,
        tx: HUB_TX,
        direction: 'outbound',
        relayData: RELAY_DATA,
        dstChainKey: TRON,
      });

      expect(result.ok, label).toBe(false);
      expect(!result.ok && result.error.phase, label).toBe('relay');
    }
    expect(release).not.toHaveBeenCalled();
  });

  describe('submitHubDelivery', () => {
    it('submits the hub tx to the intent relay under the hub chain id, without waiting, mapping a refusal onto the relay phase', async () => {
      const submit = vi
        .spyOn(IntentRelayApiService, 'submitTransaction')
        .mockResolvedValueOnce({ ok: true, value: { success: true, message: 'ok' } } as never)
        .mockResolvedValueOnce({ ok: false, error: new Error('SUBMIT_TX_FAILED') });
      const wait = vi.spyOn(IntentRelayApiService, 'relayTxAndWaitPacket');

      const submitted = await spoke.submitHubDelivery(HUB_TX);

      expect(submitted).toEqual({ ok: true, value: undefined });
      expect(submit).toHaveBeenCalledWith(
        { action: 'submit', params: { chain_id: '146', tx_hash: HUB_TX } },
        sodax.config.relay.relayerApiEndpoint,
      );
      expect(wait).not.toHaveBeenCalled();

      const refused = await spoke.submitHubDelivery(HUB_TX);
      expect(!refused.ok && refused.error.phase).toBe('relay');
    });
  });

  describe('submitHubRelease and waitForHubRelease', () => {
    it('submits a release once the hub tx confirms, and returns the release without waiting for the payout', async () => {
      stubHubReceipt([bridgeRequest(4)]);
      const wait = stubRelease();

      const submitted = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON });

      const ref = { dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 4 };
      expect(submitted).toEqual({ ok: true, value: ref });
      expect(spoke.tron.submitHubRelease).toHaveBeenCalledWith(ref);
      expect(wait).not.toHaveBeenCalled();
    });

    it('refuses a reverted hub tx as a verification failure, directly or through settle, notifying nothing', async () => {
      stubHubReceipt([bridgeRequest(4)], 'reverted');
      const release = stubRelease();

      const submitted = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON });
      expect(!submitted.ok && submitted.error.phase).toBe('verification');

      const result = await spoke.settle({
        chainKey: SONIC,
        tx: HUB_TX,
        direction: 'outbound',
        relayData: RELAY_DATA,
        dstChainKey: TRON,
      });
      expect(!result.ok && result.error.phase).toBe('verification');
      expect(spoke.tron.submitHubRelease).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();
    });

    // A solver can bundle several payouts to the same MPC chain into one fill tx.
    it('picks the release by recipient from a fill that pays two intents on the same chain', async () => {
      stubHubReceipt([payoutLog(3, ALICE, 500_000_000n), payoutLog(7, BOB, 42_000_000n)]);
      stubRelease();

      const unselected = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON });
      expect(!unselected.ok && String(unselected.error.cause)).toContain('2 releases');

      const forBob = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient: BOB });
      const ref = { dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 7 };
      expect(forBob).toEqual({ ok: true, value: ref });
      expect(spoke.tron.submitHubRelease).toHaveBeenCalledTimes(1);
      expect(spoke.tron.submitHubRelease).toHaveBeenCalledWith(ref);

      const byAmount = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, amount: 500_000_000n });
      expect(byAmount.ok && byAmount.value.logIndex).toBe(3);
    });

    it('matches the recipient case-insensitively, and narrows two payouts to one recipient by amount', async () => {
      stubHubReceipt([payoutLog(1, ALICE, 5n), payoutLog(2, ALICE, 9n)]);
      stubRelease();

      const ambiguous = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient: ALICE });
      expect(!ambiguous.ok && String(ambiguous.error.cause)).toContain('log 1');

      const recipient = ALICE.toUpperCase().replace('0X', '0x') as Hex;
      const picked = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient, amount: 9n });
      expect(picked.ok && picked.value.logIndex).toBe(2);
      expect(spoke.tron.submitHubRelease).toHaveBeenCalledTimes(1);
    });

    it("refuses rather than notifying another recipient's release, even when it is the only one", async () => {
      stubHubReceipt([payoutLog(4, ALICE, 5n)]);
      stubRelease();

      const submitted = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient: BOB });

      expect(!submitted.ok && submitted.error.phase).toBe('relay');
      expect(!submitted.ok && String(submitted.error.cause)).toContain('no release matching recipient');
      expect(spoke.tron.submitHubRelease).not.toHaveBeenCalled();
    });

    it('decodes the recipient and amount of a BridgeRequest as the hub AssetManager emits it on mainnet', async () => {
      // Sonic tx 0x17a79d6d…f9a8, log 38: dstAddress and RLP payload copied verbatim.
      const data = encodeAbiParameters(
        [{ type: 'bytes' }, { type: 'bytes' }],
        [
          '0x0066000000000000000000000000000000000000',
          '0xf85194006600000000000000000000000000000000000194e77e9642c0953f804f5051e12b36b4adf86fd0efa0000000000000000000000000e9a87c16fc2eda6a9a37ddf6adbe799ee1447dfb841fe2d4e280',
        ],
      );
      stubHubReceipt([payoutLog(2, ALICE, 1n), { ...bridgeRequest(38), data }]);
      stubRelease();

      const recipient = '0x000000000000000000000000e9a87c16fc2eda6a9a37ddf6adbe799ee1447dfb';
      const picked = await spoke.submitHubRelease({
        hubTxHash: HUB_TX,
        dstChainKey: TRON,
        recipient,
        amount: 0x1fe2d4e2n,
      });

      expect(picked.ok && picked.value.logIndex).toBe(38);
    });

    it('picks the matching release past one whose payload cannot be decoded', async () => {
      stubHubReceipt([bridgeRequest(1), payoutLog(2, BOB, 7n)]);
      stubRelease();

      const submitted = await spoke.submitHubRelease({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient: BOB });

      expect(submitted.ok && submitted.value.logIndex).toBe(2);
    });

    it('submitHubReleases notifies every matching release, all of them without a selector, and fails on none', async () => {
      stubHubReceipt([payoutLog(1, ALICE, 5n), payoutLog(2, BOB, 6n), payoutLog(3, ALICE, 9n)]);
      stubRelease();
      const ref = (logIndex: number) => ({ dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex });

      const alice = await spoke.submitHubReleases({ hubTxHash: HUB_TX, dstChainKey: TRON, recipient: ALICE });
      expect(alice).toEqual({ ok: true, value: [ref(1), ref(3)] });
      expect(spoke.tron.submitHubRelease).toHaveBeenCalledTimes(2);

      const all = await spoke.submitHubReleases({ hubTxHash: HUB_TX, dstChainKey: TRON });
      expect(all.ok && all.value.map(release => release.logIndex)).toEqual([1, 2, 3]);

      vi.mocked(spoke.tron.submitHubRelease).mockClear();
      const none = await spoke.submitHubReleases({ hubTxHash: HUB_TX, dstChainKey: TRON, amount: 1n });
      expect(!none.ok && String(none.error.cause)).toContain('no release matching amount 1');
      expect(spoke.tron.submitHubRelease).not.toHaveBeenCalled();
    });

    it('settleHubRelease takes one object with a selector, and keeps its positional form', async () => {
      stubHubReceipt([payoutLog(3, ALICE, 5n), payoutLog(7, BOB, 6n)]);
      const wait = stubRelease();

      const settled = await spoke.settleHubRelease({
        hubTxHash: HUB_TX,
        dstChainKey: TRON,
        recipient: BOB,
        timeout: 1_000,
      });

      const ref = { dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 7 };
      expect(settled).toEqual({ ok: true, value: { srcChainTxHash: HUB_TX, dstChainTxHash: PAYOUT } });
      expect(wait).toHaveBeenCalledWith(ref, 1_000);

      const positional = await spoke.settleHubRelease(HUB_TX, TRON, 1_000);
      expect(!positional.ok && String(positional.error.cause)).toContain('2 releases');
      expect(!(await spoke.settleHubRelease({ hubTxHash: HUB_TX, dstChainKey: ARBITRUM })).ok).toBe(true);
    });

    it('waits on a submitted release by the same reference, to its payout', async () => {
      const wait = stubRelease();
      const ref = { dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 4 } satisfies HubRelease;

      const settled = await spoke.waitForHubRelease({ release: ref, timeout: 1_000 });

      expect(wait).toHaveBeenCalledWith(ref, 1_000);
      expect(settled).toEqual({ ok: true, value: { srcChainTxHash: HUB_TX, dstChainTxHash: PAYOUT } });
    });
  });

  describe('getHubRelease', () => {
    const readReceipt = (logs: ReturnType<typeof bridgeRequest>[]) =>
      vi
        .spyOn(sodax.hubProvider.publicClient, 'getTransactionReceipt')
        // Only `logs` is read; a full receipt carries block data the test has no use for.
        .mockResolvedValue({ status: 'success', logs } as unknown as TransactionReceipt);

    it('reads the record by the BridgeRequest log, and notifies nothing', async () => {
      readReceipt([bridgeRequest(1, chainTopic(42161n)), bridgeRequest(4)]);
      const record = {
        ok: true as const,
        value: { depositId: 'id', status: 'pending' as const, createdAt: null, txs: {} },
      };
      const read = vi.spyOn(spoke.tron, 'getHubReleaseRecord').mockResolvedValue(record);
      const wait = stubRelease();

      expect(await spoke.getHubRelease(HUB_TX)).toEqual(record);
      expect(read).toHaveBeenCalledWith({ dstChainKey: TRON, hubChainId: '146', hubTxHash: HUB_TX, logIndex: 4 });
      expect(wait).not.toHaveBeenCalled();
    });

    it('is undefined for a hub tx with a BridgeRequest from another contract, leaving it to the intent relay', async () => {
      readReceipt([bridgeRequest(2, TRON_TOPIC, '0x1111111111111111111111111111111111111111')]);
      const read = vi.spyOn(spoke.tron, 'getHubReleaseRecord');

      expect(await spoke.getHubRelease(HUB_TX)).toBeUndefined();
      expect(read).not.toHaveBeenCalled();
    });

    it('fails rather than guessing between two releases to the same chain, or on an unreadable receipt', async () => {
      readReceipt([bridgeRequest(1), bridgeRequest(2)]);
      const read = vi.spyOn(spoke.tron, 'getHubReleaseRecord').mockResolvedValue({
        ok: true,
        value: { depositId: 'id', status: 'minted', createdAt: null, txs: {} },
      });

      expect((await spoke.getHubRelease(HUB_TX))?.ok).toBe(false);
      expect(read).not.toHaveBeenCalled();

      vi.spyOn(sodax.hubProvider.publicClient, 'getTransactionReceipt').mockRejectedValue(new Error('not found'));
      expect((await spoke.getHubRelease(HUB_TX))?.ok).toBe(false);
    });
  });
});

// The non-blocking primitives a backend drives on its own schedule, persisting only the reference.
describe('SpokeService — MPC relay submit and read', () => {
  it('submits a broadcast deposit without waiting for the mint, and reads a withdraw-auth once by its tracking id', async () => {
    const submit = vi.spyOn(spoke.tron, 'submitDeposit').mockResolvedValue({ ok: true, value: undefined });
    const wait = vi.spyOn(spoke.tron, 'waitForDeposit');

    expect(await spoke.submitMpcDeposit({ chainKey: TRON, txHash: SRC_TX })).toEqual({ ok: true, value: undefined });
    expect(submit).toHaveBeenCalledWith(SRC_TX);
    expect(wait).not.toHaveBeenCalled();

    const record = { ok: true as const, value: { trackingId: '0xtrack' as const, status: 'submitted' as const } };
    const read = vi.spyOn(spoke.tron, 'getWithdrawalRecord').mockResolvedValue(record);

    expect(await spoke.getMpcRelayWithdrawal({ chainKey: TRON, trackingId: '0xtrack' })).toEqual(record);
    expect(read).toHaveBeenCalledWith('0xtrack');
  });
});

describe('MPC-relay waits without a transaction hash', () => {
  const services: Record<MpcRelayChainKey, Pick<typeof spoke.tron, 'waitForDeposit' | 'waitForHubRelease'>> = {
    tron: spoke.tron,
    xrp: spoke.xrp,
    monad: spoke.monad,
    ton: spoke.ton,
    zcash: spoke.zcash,
    cardano: spoke.cardano,
    'bitcoin-mpc': spoke.bitcoinMpc,
  };
  const waits = Object.entries(services).flatMap(([chainKey, service]) => [
    { chainKey, wait: 'waitForDeposit', run: () => service.waitForDeposit('') },
    {
      chainKey,
      wait: 'waitForHubRelease',
      run: () => service.waitForHubRelease({ dstChainKey: TRON, hubChainId: '146', hubTxHash: '', logIndex: 0 }),
    },
  ]);

  it('refuses a hash an untyped caller passed as a number, which every repeat would throw on', async () => {
    const untyped: string = JSON.parse('123');

    expect(await spoke.tron.waitForDeposit(untyped)).toEqual({
      ok: false,
      error: new Error('mpc-relay: cannot wait without a transaction hash'),
    });
  });

  it.each(waits)('$chainKey $wait fails at once and schedules no notification', async ({ run }) => {
    vi.useFakeTimers();
    const fetch = stubFetch();
    try {
      const result = await run();

      expect(result).toEqual({ ok: false, error: new Error('mpc-relay: cannot wait without a transaction hash') });
      expect(vi.getTimerCount()).toBe(0);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
