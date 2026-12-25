import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChainKeys, injectiveSupportedTokens, type SpokeChainKey } from '@sodax/types';
import { toHex } from 'viem';
import { encodeAddress, encodeTokenIdentifier, getRandomBytes, randomUint256 } from './shared-utils.js';

/**
 * BRIDGE-M-2: a malformed recipient encodes cleanly, the hub burns the tokens and the spoke reverts with no refund, so
 * it must be rejected here.
 */
describe('encodeAddress destination validation (BRIDGE-M-2)', () => {
  const utf8Hex = (address: string) => toHex(Buffer.from(address, 'utf-8'));

  it('passes a valid EVM spoke recipient through unchanged', () => {
    const evm = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
    expect(encodeAddress(ChainKeys.BASE_MAINNET, evm)).toBe(evm);
  });

  /** Asserts every `[label, address]` row is refused on `chainKey` with `message`. */
  const expectAllRejected = (
    chainKey: SpokeChainKey,
    rows: Array<[label: string, address: string]>,
    message: RegExp,
  ) => {
    for (const [label, address] of rows) expect(() => encodeAddress(chainKey, address), label).toThrow(message);
  };

  it('rejects a malformed EVM recipient: a wrong length or a failed EIP-55 checksum', () => {
    expectAllRejected(
      ChainKeys.BASE_MAINNET,
      [
        ['39 hex chars (the stranded-funds case)', `0x${'a'.repeat(39)}`],
        // The mistyped-recipient case: right length, right alphabet, one character off.
        ['mixed case failing its EIP-55 checksum', '0x1468d3529032106291433B7e9e3026dF1Ff78F32'],
      ],
      /Invalid EVM address/,
    );
  });

  it('utf-8 encodes a valid NEAR account id (an implicit account)', () => {
    const address = 'f'.repeat(64);
    expect(encodeAddress(ChainKeys.NEAR_MAINNET, address)).toBe(utf8Hex(address));
  });

  it('rejects a malformed NEAR account id: uppercase, too short or over 64 chars', () => {
    expectAllRejected(
      ChainKeys.NEAR_MAINNET,
      [
        ['uppercase', 'Alice.near'],
        ['too short', 'a'],
        ['over 64 chars', 'a'.repeat(65)],
      ],
      /Invalid NEAR account id/,
    );
  });

  it('utf-8 encodes a checksum-valid Injective recipient (the Injective docs address)', () => {
    const address = 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r';
    expect(encodeAddress(ChainKeys.INJECTIVE_MAINNET, address)).toBe(utf8Hex(address));
  });

  it('rejects a malformed Injective recipient: another bech32 prefix or a checksum typo', () => {
    expectAllRejected(
      ChainKeys.INJECTIVE_MAINNET,
      [
        ['other bech32 prefix', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
        ['in-charset single-char typo (checksum)', 'inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885q'],
      ],
      /Invalid Injective address/,
    );
  });
});

/**
 * On NEAR and Injective token identifiers are not addresses, so the recipient validators would reject them.
 */
describe('encodeTokenIdentifier (BOT-R1)', () => {
  const utf8Hex = (value: string) => toHex(Buffer.from(value, 'utf-8'));

  // Real configured identifiers — the exact values the default simulation path feeds through.
  it('utf-8 encodes a configured Injective identifier, which the recipient validator rejects', () => {
    const token = injectiveSupportedTokens.USDC.address;
    expect(encodeTokenIdentifier(ChainKeys.INJECTIVE_MAINNET, token)).toBe(utf8Hex(token));
    // Companion: the RECIPIENT validators must keep rejecting these — the split is the fix.
    expect(() => encodeAddress(ChainKeys.INJECTIVE_MAINNET, token)).toThrow(/Invalid/);
  });

  it('delegates every other family to the validated encodeAddress path', () => {
    const evm = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';
    expect(encodeTokenIdentifier(ChainKeys.BASE_MAINNET, evm)).toBe(evm);
    expect(() => encodeTokenIdentifier(ChainKeys.BASE_MAINNET, 'not-a-token')).toThrow(/Invalid EVM address/);
  });
});

/** SWAP-M-2: the bytes once came from Math.random. */
describe('getRandomBytes / randomUint256 (CSPRNG)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns a Uint8Array of the requested length, sourced from crypto.getRandomValues, not Math.random', () => {
    const cryptoSpy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const mathSpy = vi.spyOn(Math, 'random');
    const bytes = getRandomBytes(32);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes).toHaveLength(32);
    expect(cryptoSpy).toHaveBeenCalledTimes(1);
    expect(mathSpy).not.toHaveBeenCalled();
    expect(getRandomBytes(0)).toHaveLength(0);
  });

  it('randomUint256 hex-encodes the 32 CSPRNG bytes into a bigint within the uint256 range', () => {
    const value = randomUint256();
    expect(value).toBeGreaterThanOrEqual(0n);
    expect(value).toBeLessThan(2n ** 256n);
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(array => {
      (array as Uint8Array).fill(0xff);
      return array;
    });
    expect(randomUint256()).toBe(2n ** 256n - 1n);
  });
});
