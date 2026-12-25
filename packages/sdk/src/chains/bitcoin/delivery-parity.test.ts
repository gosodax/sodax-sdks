import {
  decodeBase58CheckAddress,
  decodeBech32Address,
  ecc,
  encodeBase58CheckAddress,
  encodeBech32Address,
} from '@sodax/bitcoin-sdk';
import { bytesToHex } from 'viem';
import { expect, it } from 'vitest';
import { bitcoinRecipientBytes, isStandardBitcoinRecipientScript } from '../../delivery/bitcoin.js';
import { outcomeOf, randomBytes, recordedSeeds, sequence } from '../../test-utils/codecParity.js';

/** The script a release pays, read with the Bitcoin library's decoders and curve check, which delivery's code replaced. */
function libraryRecipientBytes(address: string): string {
  let script: Uint8Array;
  if (/^bc1/i.test(address)) {
    const { prefix, version, data } = decodeBech32Address(address);
    const known =
      prefix === 'bc' &&
      ((version === 0 && (data.length === 20 || data.length === 32)) || (version === 1 && ecc.isXOnlyPoint(data)));
    if (!known) throw new Error('not a standard segwit address');
    script = Uint8Array.from([version === 0 ? 0x00 : 0x51, data.length, ...data]);
  } else {
    const { version, hash } = decodeBase58CheckAddress(address);
    if (version === 0x00) script = Uint8Array.from([0x76, 0xa9, 0x14, ...hash, 0x88, 0xac]);
    else if (version === 0x05) script = Uint8Array.from([0xa9, 0x14, ...hash, 0x87]);
    else throw new Error('not a mainnet address');
  }
  if (!isStandardBitcoinRecipientScript(script)) throw new Error('not a standard recipient');
  return bytesToHex(script);
}

const BECH32_CHARACTERS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BASE58_CHARACTERS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

it('reads a Bitcoin address to the script the Bitcoin library reads, damaged ones included', () => {
  const next = sequence(860);
  const addresses = [...recordedSeeds('bitcoin-mpc').addresses];
  for (let round = 0; round < 300; round++) {
    // About half of all 32-byte values are the x coordinate of a curve point, which Taproot requires.
    addresses.push(encodeBech32Address('bc', 1, randomBytes(next, 32)));
    addresses.push(encodeBech32Address('bc', 0, randomBytes(next, round % 2 ? 20 : 32)));
    addresses.push(encodeBech32Address(round % 5 ? 'bc' : 'tb', next(17), randomBytes(next, 2 + next(39))));
    addresses.push(encodeBase58CheckAddress([0x00, 0x05, 0x6f, 0xc4, next(256)][next(5)] ?? 0, randomBytes(next, 20)));
  }
  for (const seed of addresses) {
    const alphabet = /^(bc|tb)1/i.test(seed) ? BECH32_CHARACTERS : BASE58_CHARACTERS;
    const at = next(seed.length);
    const damaged = seed.slice(0, at) + alphabet.charAt(next(alphabet.length)) + seed.slice(at + 1);
    for (const address of [seed, damaged, seed.toUpperCase(), seed.slice(0, -1), `${seed}q`]) {
      expect(
        outcomeOf(() => bitcoinRecipientBytes(address)),
        address,
      ).toEqual(outcomeOf(() => libraryRecipientBytes(address)));
    }
  }
});
