// Bitcoin mainnet addresses, sender identities and recipient scripts, without Buffer or bitcoinjs-lib.
import {
  decodeBase58CheckAddress,
  decodeBech32Address,
  ecc,
  encodeBase58CheckAddress,
  encodeBech32Address,
} from '@sodax/bitcoin-sdk';
import { bytesToHex, hexToBytes, type Hex } from 'viem';

const MAINNET_BECH32_PREFIX = 'bc';
const MAINNET_P2PKH_VERSION = 0x00;
const MAINNET_P2SH_VERSION = 0x05;

/** Sender address types the relay binds a hub wallet to. P2SH and P2WSH carry no single key, so they cannot own one. */
export type BitcoinAddressKind = 'p2pkh' | 'p2wpkh' | 'p2tr';

export type ParsedBitcoinAddress = {
  kind: BitcoinAddressKind;
  /** The scriptPubKey the address pays. */
  script: Uint8Array;
  /** Hub-wallet and withdraw-auth identity: hash160 for P2PKH/P2WPKH (shared by a key's `1…` and `bc1q…`), the
   * 32-byte output key for Taproot. */
  identity: Uint8Array;
};

type StandardScript = { kind: BitcoinAddressKind | 'p2sh' | 'p2wsh'; hash: Uint8Array };

/** The five standard output templates, with the key or script hash each one carries. */
function matchStandardScript(s: Uint8Array): StandardScript | undefined {
  if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 0x14 && s[23] === 0x88 && s[24] === 0xac) {
    return { kind: 'p2pkh', hash: s.slice(3, 23) };
  }
  if (s.length === 23 && s[0] === 0xa9 && s[1] === 0x14 && s[22] === 0x87)
    return { kind: 'p2sh', hash: s.slice(2, 22) };
  if (s.length === 22 && s[0] === 0x00 && s[1] === 0x14) return { kind: 'p2wpkh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x00 && s[1] === 0x20) return { kind: 'p2wsh', hash: s.slice(2) };
  if (s.length === 34 && s[0] === 0x51 && s[1] === 0x20) return { kind: 'p2tr', hash: s.slice(2) };
  return undefined;
}

export const p2pkhScript = (hash: Uint8Array): Uint8Array => Uint8Array.from([0x76, 0xa9, 0x14, ...hash, 0x88, 0xac]);
const p2shScript = (hash: Uint8Array): Uint8Array => Uint8Array.from([0xa9, 0x14, ...hash, 0x87]);

/** The scriptPubKey of a standard mainnet address. A Taproot key off the curve is refused: nobody could spend it. */
function toOutputScript(address: string): Uint8Array {
  if (/^bc1/i.test(address)) {
    const { prefix, version, data } = decodeBech32Address(address);
    if (prefix !== MAINNET_BECH32_PREFIX) throw new Error(`unexpected prefix ${prefix}`);
    if (version === 0 && (data.length === 20 || data.length === 32)) {
      return Uint8Array.from([0x00, data.length, ...data]);
    }
    if (version === 1 && ecc.isXOnlyPoint(data)) return Uint8Array.from([0x51, data.length, ...data]);
    throw new Error(`unsupported witness version ${version} program of ${data.length} bytes`);
  }
  const { version, hash } = decodeBase58CheckAddress(address);
  if (version === MAINNET_P2PKH_VERSION) return p2pkhScript(hash);
  if (version === MAINNET_P2SH_VERSION) return p2shScript(hash);
  throw new Error(`unexpected address version ${version}`);
}

function fromStandardScript({ kind, hash }: StandardScript): string {
  switch (kind) {
    case 'p2pkh':
      return encodeBase58CheckAddress(MAINNET_P2PKH_VERSION, hash);
    case 'p2sh':
      return encodeBase58CheckAddress(MAINNET_P2SH_VERSION, hash);
    case 'p2wpkh':
    case 'p2wsh':
      return encodeBech32Address(MAINNET_BECH32_PREFIX, 0, hash);
    case 'p2tr':
      return encodeBech32Address(MAINNET_BECH32_PREFIX, 1, hash);
  }
}

/** Parses a mainnet sender address; throws for P2SH, P2WSH, other networks and malformed input. */
export function parseBitcoinAddress(address: string): ParsedBitcoinAddress {
  let outputScript: Uint8Array;
  try {
    outputScript = toOutputScript(address);
  } catch (error) {
    throw new Error(`[bitcoin] ${address} is not a Bitcoin mainnet address`, { cause: error });
  }
  const standard = matchStandardScript(outputScript);
  if (!standard || standard.kind === 'p2sh' || standard.kind === 'p2wsh') {
    throw new Error(
      `[bitcoin] ${address} cannot own Bitcoin funds: use a legacy 1…, native SegWit bc1q… or Taproot bc1p… address`,
    );
  }
  return { kind: standard.kind, script: outputScript, identity: standard.hash };
}

export function bitcoinIdentityBytes(address: string): Hex {
  return bytesToHex(parseBitcoinAddress(address).identity);
}

/** Mirrors the bridge contract's `assert_standard_recipient`: the five standard templates with a non-zero hash. */
export function isStandardBitcoinRecipientScript(s: Uint8Array): boolean {
  return matchStandardScript(s)?.hash.some(x => x !== 0) ?? false;
}

/** The scriptPubKey a release pays (`AssetManager.transfer` `to`); any standard mainnet address may receive. */
export function bitcoinRecipientBytes(address: string): Hex {
  let outputScript: Uint8Array;
  try {
    outputScript = toOutputScript(address);
  } catch (error) {
    throw new Error(`[bitcoin] invalid Bitcoin mainnet recipient: ${address}`, { cause: error });
  }
  if (!isStandardBitcoinRecipientScript(outputScript)) {
    throw new Error(`[bitcoin] ${address} is not a standard recipient the relay can pay`);
  }
  return bytesToHex(outputScript);
}

/** Inverse of {@link bitcoinRecipientBytes}. */
export function bitcoinAddressFromRecipientBytes(encoded: Hex): string {
  const script = hexToBytes(encoded);
  const standard = matchStandardScript(script);
  if (!standard || !isStandardBitcoinRecipientScript(script)) {
    throw new Error(`[bitcoin] ${encoded} is not a standard recipient script`);
  }
  return fromStandardScript(standard);
}
