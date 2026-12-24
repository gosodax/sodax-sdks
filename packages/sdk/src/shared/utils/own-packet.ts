import type { SpokeChainKey } from '@sodax/types';
import { fromRlp } from 'viem';
import type { RelayExtraData } from '../types/relay-types.js';
import { isEvmSpokeOnlyChainKeyType } from '../guards.js';

type Packet = { payload: string; dst_address?: string };

const bareHex = (hex: string): string => hex.replace(/^0x/i, '').toLowerCase();

/** A plain 20-byte address as bare hex; `undefined` for any other form, which is then not compared. */
function bareAddress(value: unknown): string | undefined {
  const hex = typeof value === 'string' ? bareHex(value) : '';
  return /^[0-9a-f]{40}$/.test(hex) ? hex : undefined;
}

/** `from` and `to` of a deposit payload, RLP `[token, from, to, amount, data]`; both `undefined` when it is not one. */
function depositParties(payload: string): { from?: string; to?: string } {
  try {
    const fields = fromRlp(`0x${bareHex(payload)}`, 'hex');
    if (!Array.isArray(fields) || fields.length !== 5) return {};
    return { from: bareAddress(fields[1]), to: bareAddress(fields[2]) };
  } catch {
    return {};
  }
}

/**
 * Tells the caller's relay packet from another user's when one source tx holds several deposits.
 * An EVM spoke packet is the caller's when its payload ends with the deposit data and its target, if readable, is
 * `relayData.address`. `undefined` means "cannot tell": no data, or a source chain whose payload does not end with it.
 */
export function ownPacketMatcher(
  srcChainKey: SpokeChainKey,
  relayData: RelayExtraData | undefined,
): ((packet: Packet) => boolean) | undefined {
  const own = bareHex(relayData?.payload ?? '');
  if (!own || !isEvmSpokeOnlyChainKeyType(srcChainKey)) return undefined;
  const ownTarget = bareAddress(relayData?.address);
  return ({ payload, dst_address }) => {
    // The payload is untrusted runtime input, so its type is checked.
    if (typeof payload !== 'string') return false;
    const hex = bareHex(payload);
    if (!hex.endsWith(own)) return false;
    // A bare message's target is the packet's; a deposit's packet goes to the hub asset manager, so read the payload.
    const target = hex === own ? bareAddress(dst_address) : depositParties(hex).to;
    return !target || !ownTarget || target === ownTarget;
  };
}

/**
 * For a caller who lost the `relayData`: picks the packet of the deposit `depositor` sent, since an EVM spoke writes the
 * account that called it into `from`. A packet without a readable `from` is taken only when it is the only one.
 * `undefined` means "cannot tell".
 */
export function depositorPacketSelector(
  srcChainKey: SpokeChainKey,
  depositor: string | undefined,
): (<P extends Packet>(packets: P[]) => P | undefined) | undefined {
  const own = bareAddress(depositor);
  if (!own || !isEvmSpokeOnlyChainKeyType(srcChainKey)) return undefined;
  return packets =>
    packets.find(({ payload }) => {
      const { from } = depositParties(payload);
      return from ? from === own : packets.length === 1;
    });
}

/** For the backend's answer: true only when it names a packet and that packet is not the caller's. */
export function foreignPacketCheck(
  srcChainKey: SpokeChainKey,
  relayData: RelayExtraData | undefined,
): ((result: { packetData?: Packet }) => boolean) | undefined {
  const isOwn = ownPacketMatcher(srcChainKey, relayData);
  return isOwn && (({ packetData }) => !!packetData && !isOwn(packetData));
}
