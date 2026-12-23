import { createHash } from 'node:crypto';
import type { Network, Payment } from 'bitcoinjs-lib';

const NETWORKS = ['bitcoin', 'testnet'] as const;
const ADDRESS_TYPES = ['P2PKH', 'P2SH', 'P2WPKH', 'P2TR'] as const;
const KEY_COUNT = 6;

type NetworkName = (typeof NETWORKS)[number];
type AddressType = (typeof ADDRESS_TYPES)[number];

interface KeyPairLike {
  publicKey: Buffer;
  toWIF(): string;
  tweak(t: Buffer): KeyPairLike;
  sign(hash: Buffer, lowR?: boolean): Buffer;
  verify(hash: Buffer, signature: Buffer): boolean;
  signSchnorr(hash: Buffer): Buffer;
  verifySchnorr(hash: Buffer, signature: Buffer): boolean;
}

/** What upstream and this package both offer, so the same inputs run through either. */
export interface BitcoinLibrary<K extends KeyPairLike> {
  networks: Record<NetworkName, Network>;
  keyPair(privateKey: Buffer, network: Network): K;
  payment(keyPair: K, addressType: AddressType): Payment;
  tapTweak(xOnly: Buffer): Buffer;
  addTweak(xOnly: Buffer, tweak: Buffer): { parity: number; xOnlyPubkey: Uint8Array } | null;
  isXOnlyPoint(xOnly: Buffer): boolean;
  signRecoverable(hash: Buffer, privateKey: Buffer): { signature: Uint8Array; recovery: number };
  signMessage(keyPair: K, addressType: AddressType, message: string): Promise<string>;
  signPsbt(signer: KeyPairLike, payment: Payment): { signed: string; transaction: string };
  decodeBech32(address: string): { prefix: string; version: number | undefined; data: Uint8Array };
  decodeBase58Check(address: string): { version: number; hash: Uint8Array };
}

const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

/** An error becomes its message, so both sides must also reject the same input for the same reason. */
function outcome(run: () => unknown): unknown {
  try {
    return run();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Only whether decoding succeeds and what it yields; SODAX never shows the reason for a failure. */
function decoded(run: () => unknown): unknown {
  try {
    return run();
  } catch {
    return 'invalid';
  }
}

const describePayment = (payment: Payment): Record<string, unknown> => ({
  name: payment.name,
  network: payment.network,
  address: payment.address,
  // Upstream sets `null` for a Taproot output without scripts, which its own type leaves out.
  hash: payment.hash ? hex(payment.hash) : undefined,
  output: payment.output && hex(payment.output),
  pubkey: payment.pubkey && hex(payment.pubkey),
  internalPubkey: payment.internalPubkey && hex(payment.internalPubkey),
  redeemVersion: payment.redeemVersion,
  redeem: payment.redeem && describePayment(payment.redeem),
  unset: [payment.input, payment.witness, payment.signature, payment.data, payment.scriptTree].every(
    value => value === undefined,
  ),
});

const MESSAGES = ['', 'hello', 'é✓', 'x'.repeat(252), 'x'.repeat(253), 'x'.repeat(70_000)];

const FIXED_ADDRESSES = [
  '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy',
  'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn',
  '2MzQwSSnBHWHqSAqtTVQ6v47XtaisrJa1Vc',
  'BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4',
  'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
  'tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7',
  'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0',
  // Segwit version 0 with a bech32m checksum, version 1 with a bech32 one, and mixed case.
  'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh',
  'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd',
  'bc1qW508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
  'bc1gmk9yu',
  'cosmos1qypqxpq9qcrsszg2pvxq6rs0zqg3yyc5lzv7xu',
  '0x0000000000000000000000000000000000000000',
  '1',
  'bc1',
  '',
];

const swapCharacter = (address: string, index: number): string =>
  `${address.slice(0, index)}${address[index] === 'q' ? 'p' : 'q'}${address.slice(index + 1)}`;

export async function runScenarios<K extends KeyPairLike>(
  library: BitcoinLibrary<K>,
): Promise<Record<string, unknown>> {
  const results: Record<string, unknown> = {};
  const addresses = [...FIXED_ADDRESSES];

  for (const networkName of NETWORKS) {
    const network = library.networks[networkName];
    for (let index = 0; index < KEY_COUNT; index++) {
      const name = `${networkName} key ${index}`;
      const secret = sha256(`sodax bitcoin parity ${index}`);
      const hash = sha256(`hash ${index}`);
      const keyPair = library.keyPair(secret, network);
      const xOnly = keyPair.publicKey.subarray(1);
      const tweaked = keyPair.tweak(library.tapTweak(xOnly));
      const signature = keyPair.sign(hash);
      const schnorr = tweaked.signSchnorr(hash);
      const recoverable = library.signRecoverable(hash, secret);
      const highS = Buffer.concat([signature.subarray(0, 32), negateScalar(signature.subarray(32))]);

      results[`${name}: key pair`] = {
        publicKey: hex(keyPair.publicKey),
        wifHash: hex(sha256(keyPair.toWIF())),
        tweakedPublicKey: hex(tweaked.publicKey),
        signature: hex(signature),
        lowR: hex(keyPair.sign(hash, true)),
        schnorr: hex(schnorr),
        recoverable: { signature: hex(recoverable.signature), recovery: recoverable.recovery },
        verify: [signature, highS, schnorr].map(value => keyPair.verify(hash, value)),
        verifySchnorr: [signature, schnorr].map(value => tweaked.verifySchnorr(hash, value)),
      };

      for (const addressType of ADDRESS_TYPES) {
        const payment = library.payment(keyPair, addressType);
        if (payment.address) addresses.push(payment.address, swapCharacter(payment.address, 10 + index));
        const signer = addressType === 'P2TR' ? tweaked : keyPair;
        results[`${name}: ${addressType}`] = {
          payment: describePayment(payment),
          psbt: library.signPsbt(signer, payment),
          message: await library.signMessage(keyPair, addressType, `message ${index}`),
        };
      }
    }
  }

  const keyPair = library.keyPair(sha256('sodax bitcoin messages'), library.networks.bitcoin);
  for (const addressType of ADDRESS_TYPES) {
    results[`messages: ${addressType}`] = await Promise.all(
      MESSAGES.map(message => library.signMessage(keyPair, addressType, message)),
    );
  }

  results.addresses = addresses.map(address => [
    address,
    decoded(() => {
      const { prefix, version, data } = library.decodeBech32(address);
      return { prefix, version, data: hex(data) };
    }),
    decoded(() => {
      const { version, hash } = library.decodeBase58Check(address);
      return { version, hash: hex(hash) };
    }),
  ]);

  const { bitcoin } = library.networks;
  const xOnly = keyPair.publicKey.subarray(1);
  const zero = Buffer.alloc(32);
  const max = Buffer.alloc(32, 0xff);
  results['invalid input'] = {
    zeroKey: outcome(() => library.keyPair(zero, bitcoin)),
    keyAboveOrder: outcome(() => library.keyPair(max, bitcoin)),
    shortKey: outcome(() => library.keyPair(Buffer.alloc(31, 1), bitcoin)),
    longKey: outcome(() => library.keyPair(Buffer.alloc(33, 1), bitcoin)),
    isXOnlyPoint: [xOnly, zero, max, xOnly.subarray(1), keyPair.publicKey].map(key => library.isXOnlyPoint(key)),
    tweakNotAPoint: outcome(() => library.addTweak(zero, zero)),
    tweakTooLarge: outcome(() => library.addTweak(xOnly, max)),
    tweakZero: outcome(() => hex(library.addTweak(xOnly, zero)?.xOnlyPubkey ?? zero)),
  };
  return results;
}

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const negateScalar = (scalar: Buffer): Buffer =>
  Buffer.from((CURVE_ORDER - BigInt(`0x${hex(scalar)}`)).toString(16).padStart(64, '0'), 'hex');

/** Zeroes the random bytes of Schnorr signing, which BIP-340 lets differ between two valid signatures. */
export function fixRandomness(): void {
  Object.defineProperty(globalThis.crypto, 'getRandomValues', {
    configurable: true,
    value: (bytes: Uint8Array) => bytes.fill(0),
  });
}
