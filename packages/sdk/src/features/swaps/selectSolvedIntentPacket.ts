import { fromRlp, toHex, toRlp, type Address, type Hex } from 'viem';
import type { PacketData } from '../../shared/types/relay-types.js';

/** RLP field[1] (the message target) as lowercase hex, or `undefined` if malformed. Never throws. */
export function decodePacketIntentTarget(payload: string): string | undefined {
  try {
    const unprefixed = payload.startsWith('0x') ? payload.slice(2) : payload;
    // Reads hex bytes up to the first pair that is not hex and ignores the rest.
    const encoded: Hex = `0x${(/^(?:[0-9a-f]{2})*/i.exec(unprefixed)?.[0] ?? '').toLowerCase()}`;
    const decoded = fromRlp(encoded, 'bytes');
    // `fromRlp` accepts trailing bytes and non-canonical lengths; only a canonical list re-encodes to its input.
    if (!Array.isArray(decoded) || toRlp(decoded) !== encoded) return undefined;
    const target = decoded[1];
    if (!(target instanceof Uint8Array) || target.length === 0) return undefined;
    return toHex(target);
  } catch {
    return undefined;
  }
}

/**
 * A fill emits several packets; the user's delivery targets the intents contract (others are internal hops).
 * Fallbacks (single candidate, else highest `conn_sn`) assume the relayer returns a fill's packets together.
 */
export function selectSolvedIntentPacket(packets: PacketData[], intentsContract: Address): PacketData | undefined {
  if (packets.length <= 1) return packets[0];
  const target = intentsContract.toLowerCase();
  const matched = packets.find(packet => decodePacketIntentTarget(packet.payload) === target);
  if (matched) return matched;
  return packets.reduce((highest, packet) => (packet.conn_sn > highest.conn_sn ? packet : highest));
}
