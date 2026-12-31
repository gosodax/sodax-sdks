// Test-only fixtures for one source tx holding two users' deposits: the caller's ("mine") and another user's.
import { getIntentRelayChainId, type PacketDataV2, type SpokeChainKey } from '@sodax/types';
import { vi } from 'vitest';
import { jsonErrorResponse, okResponse } from './fetch.js';

export const SHARED_TX = `0x${'ab'.repeat(32)}` as const;
/** The caller's deposit data; `mine`'s payload ends with it and `others`' does not. */
export const MY_DATA = '0xda7a01';
export const MY_HUB_TX = `0x${'aa'.repeat(32)}`;
/** The requests of a client-side relay that finds its packet on the first poll. */
export const RELAYED = ['relay submit', 'relay get_transaction_packets'];

const packet = (srcChainKey: SpokeChainKey, payload: string, dstTxHash: string): PacketDataV2 => ({
  src_chain_id: Number(getIntentRelayChainId(srcChainKey)),
  src_tx_hash: SHARED_TX,
  src_address: '0xsrc',
  status: 'executed',
  dst_chain_id: 146,
  conn_sn: 1,
  dst_address: '0xdst',
  dst_tx_hash: dstTxHash,
  signatures: [],
  payload,
});

export const myPacket = (srcChainKey: SpokeChainKey) => packet(srcChainKey, 'f846da7a01', MY_HUB_TX);
export const othersPacket = (srcChainKey: SpokeChainKey, dstTxHash = `0x${'bb'.repeat(32)}`) =>
  packet(srcChainKey, 'f846da7a02', dstTxHash);

export type SharedTxBackend = { status?: string; packetData?: PacketDataV2; rejectSubmit?: boolean };

/**
 * Stubs `fetch` with a backend answering as `backend` says and a relay holding both packets, the other user's first.
 * Returns the live list of requests, in order. The caller unstubs globals.
 */
export function stubSharedTxFetch(
  { status, packetData, rejectSubmit }: SharedTxBackend,
  service: { path: string; terminalStatus: string; srcChainKey: SpokeChainKey; resultExtras?: object },
): string[] {
  const { path, terminalStatus, srcChainKey, resultExtras } = service;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    const { pathname } = new URL(url);
    if (pathname === `/v1/${path}/submit-tx`) {
      calls.push('backend submit');
      return rejectSubmit
        ? jsonErrorResponse(409, { message: 'Conflict' })
        : okResponse({ success: true, data: { status: 'inserted', message: 'accepted' } });
    }
    if (pathname === `/v1/${path}/submit-tx/status`) {
      calls.push('backend status');
      const result = { dstIntentTxHash: packetData?.dst_tx_hash ?? MY_HUB_TX, packetData, ...resultExtras };
      const data = { txHash: SHARED_TX, srcChainKey, status: status ?? terminalStatus, processingAttempts: 1, result };
      return okResponse({ success: true, data });
    }
    const action = init?.body ? JSON.parse(init.body).action : undefined;
    calls.push(`relay ${action}`);
    if (action === 'submit') return okResponse({ success: true, message: 'ok' });
    if (action === 'get_transaction_packets') {
      return okResponse({ success: true, data: [othersPacket(srcChainKey), myPacket(srcChainKey)] });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  return calls;
}
