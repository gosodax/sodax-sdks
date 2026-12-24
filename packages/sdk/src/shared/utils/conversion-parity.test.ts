import { describe, expect, it } from 'vitest';
import { CHAIN_KEYS, type Hex, type SpokeChainKey } from '@sodax/types';
import { isHex } from 'viem';
import { decodePacketIntentTarget } from '../../swap/selectSolvedIntentPacket.js';
import { SpokeService } from '../services/spoke/SpokeService.js';
import { encodeAddress, encodeRecipient, encodeTokenIdentifier, reverseEncodeAddress } from './shared-utils.js';
import fixture from './conversion-parity.fixture.json';

/**
 * Replays inputs recorded from the `rlp` and `Buffer` based conversions (see `recordedFrom` in the fixture).
 * These bytes derive hub wallets and release recipients, so a changed fixture row is a changed encoding.
 */
type Outcome = { result?: string | null; throws?: boolean };

function recorded(row: Outcome): Outcome {
  return row.throws ? { throws: true } : { result: row.result ?? null };
}

function outcomeOf(call: () => string | undefined): Outcome {
  try {
    return { result: call() ?? null };
  } catch {
    return { throws: true };
  }
}

function chainKeyOf(value: string): SpokeChainKey {
  const chainKey = CHAIN_KEYS.find(key => key === value);
  if (!chainKey) throw new Error(`Fixture names an unknown chain key: ${value}`);
  return chainKey;
}

function hexOf(value: string): Hex {
  if (!isHex(value, { strict: false })) throw new Error(`Fixture input must start with 0x: ${value}`);
  return value;
}

describe('conversion parity with the recorded rlp and Buffer results', () => {
  it('encodes a transfer to the recorded bytes, and throws where the recorded call threw', () => {
    for (const row of fixture.encodeTransfer) {
      const actual = outcomeOf(() =>
        SpokeService.encodeTransfer(
          hexOf(row.token),
          hexOf(row.from),
          hexOf(row.to),
          BigInt(row.amount),
          hexOf(row.data),
        ),
      );
      expect(actual, JSON.stringify(row)).toEqual(recorded(row));
    }
  });

  it('reads the recorded target, or undefined, from every relay packet payload', () => {
    for (const row of fixture.packetTargets) {
      expect(
        outcomeOf(() => decodePacketIntentTarget(row.payload)),
        row.payload,
      ).toEqual(recorded(row));
    }
  });

  it('encodes addresses, token identifiers and release recipients of every chain family to the recorded bytes', () => {
    for (const row of fixture.addresses) {
      const chainKey = chainKeyOf(row.chainKey);
      const label = `${row.chainKey} ${JSON.stringify(row.address)}`;
      expect(
        outcomeOf(() => encodeAddress(chainKey, row.address)),
        `encodeAddress ${label}`,
      ).toEqual(recorded(row.encodeAddress));
      expect(
        outcomeOf(() => encodeTokenIdentifier(chainKey, row.address)),
        `encodeTokenIdentifier ${label}`,
      ).toEqual(recorded(row.encodeTokenIdentifier));
      expect(
        outcomeOf(() => encodeRecipient(chainKey, row.address)),
        `encodeRecipient ${label}`,
      ).toEqual(recorded(row.encodeRecipient));
    }
  });

  it('decodes encoded addresses of every chain family to the recorded text, including invalid UTF-8', () => {
    for (const row of fixture.decodes) {
      const chainKey = chainKeyOf(row.chainKey);
      expect(
        outcomeOf(() => reverseEncodeAddress(chainKey, hexOf(row.encoded))),
        `${row.chainKey} ${row.encoded}`,
      ).toEqual(recorded(row));
    }
  });
});
