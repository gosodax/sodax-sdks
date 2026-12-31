import type { SpokeChainKey } from '@sodax/types';
import { isEvmSpokeOnlyChainKeyType } from '../guards.js';

const bareHex = (hex: string): string => hex.replace(/^0x/i, '').toLowerCase();

/**
 * Tells the caller's relay packet from another user's when one source tx holds several deposits.
 * An EVM spoke packet's payload ends with the deposit data. `undefined` means "cannot tell": no data, or a source
 * chain whose payload does not end with it.
 */
export function ownPacketMatcher(
  srcChainKey: SpokeChainKey,
  depositData: string | undefined,
): ((packet: { payload: string }) => boolean) | undefined {
  const own = bareHex(depositData ?? '');
  if (!own || !isEvmSpokeOnlyChainKeyType(srcChainKey)) return undefined;
  // The payload is untrusted runtime input, so its type is checked.
  return ({ payload }) => typeof payload === 'string' && bareHex(payload).endsWith(own);
}

/** For the backend's answer: true only when it names a packet and that packet is not the caller's. */
export function foreignPacketCheck(
  srcChainKey: SpokeChainKey,
  depositData: string | undefined,
): ((result: { packetData?: { payload: string } }) => boolean) | undefined {
  const isOwn = ownPacketMatcher(srcChainKey, depositData);
  return isOwn && (({ packetData }) => !!packetData && !isOwn(packetData));
}
