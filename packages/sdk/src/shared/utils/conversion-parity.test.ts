import { describe, expect, it } from 'vitest';
import { CHAIN_KEYS, type Hex, type SpokeChainKey } from '@sodax/types';
import { isHex } from 'viem';
import { decodePacketIntentTarget } from '../../features/swaps/selectSolvedIntentPacket.js';
import { SpokeService } from '../services/spoke/SpokeService.js';
import { encodeAddress, encodeRecipient, encodeTokenIdentifier, reverseEncodeAddress } from './shared-utils.js';
import fixture from './conversion-parity.fixture.json' with { type: 'json' };
import addressKinds from './address-kinds-parity.fixture.json' with { type: 'json' };

/**
 * Replays inputs recorded from the `rlp` and `Buffer` based conversions, and from each chain type's library for
 * every address kind (see `recordedFrom` in each fixture). These bytes derive hub wallets and release recipients,
 * so a changed fixture row is a changed encoding. The one decided difference is marked `notAPrincipal`.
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

  it('refuses a transfer value that is not 0x-prefixed hex, where rlp encoded it as text', () => {
    const address = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
    // @ts-expect-error a string without the 0x prefix is not Hex
    expect(() => SpokeService.encodeTransfer('6a13d0', address, address, 1n, '0x')).toThrow(/Not a hex value: 6a13d0/);
    expect(() => SpokeService.encodeTransfer(address, address, address, 1n, '0x1g')).toThrow(/Not a hex value: 0x1g/);
  });

  it('reads the recorded target, or undefined, from every relay packet payload', () => {
    for (const row of fixture.packetTargets) {
      // A list in field 1 is no target. Buffer coerced it to meaningless bytes; the reader now returns undefined.
      const expected = row.fieldOneIsList ? { result: null } : recorded(row);
      expect(
        outcomeOf(() => decodePacketIntentTarget(row.payload)),
        row.payload,
      ).toEqual(expected);
    }
  });

  it('encodes addresses, token identifiers and release recipients of every chain family to the recorded bytes', () => {
    for (const row of [...fixture.addresses, ...addressKinds.addresses]) {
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
    for (const row of [...fixture.decodes, ...addressKinds.decodes]) {
      const chainKey = chainKeyOf(row.chainKey);
      // Stacks bytes of another Clarity value were printed as that value. They are no address, so they are refused.
      const expected = 'notAPrincipal' in row && row.notAPrincipal ? { throws: true } : recorded(row);
      expect(
        outcomeOf(() => reverseEncodeAddress(chainKey, hexOf(row.encoded))),
        `${row.chainKey} ${row.encoded}`,
      ).toEqual(expected);
    }
  });
});
