import { ChainKeys, isMpcRelayChainKey, type Hex, type SpokeChainKey } from '@sodax/types';
import { bytesToHex, hexToBytes, isAddress } from 'viem';
import { invariant } from '../shared/utils/tiny-invariant.js';
import type { AddressCodec, Delivery, RecipientCheck } from './Delivery.js';
import { checkHederaDestination, type HederaDestinationReadiness } from './hedera.js';
import { READY, refusal } from './recipient.js';

function encode(address: string): Hex {
  // Strict: a wrong-length recipient ABI-encodes cleanly, the hub burns the tokens, and the spoke
  // reverts with no refund path. Lowercase passes.
  invariant(isAddress(address), `Invalid EVM address: ${address}`);
  return address;
}

function decode(encoded: Hex): string {
  return encoded;
}

/** The MPC relay pays the address as given, so its chains get it in lowercase and never the zero address. */
function encodeRecipient(address: string, chainKey: SpokeChainKey): Hex {
  if (!isMpcRelayChainKey(chainKey)) return encode(address);
  if (!isAddress(address) || /^0x0{40}$/i.test(address)) {
    throw new Error(`[encodeRecipient] invalid EVM recipient for ${chainKey}: ${address}`);
  }
  return bytesToHex(hexToBytes(address));
}

const address = { encode, decode, encodeRecipient, encodeToken: encode } satisfies AddressCodec;

/** Why a Hedera release to `address` would be refused, worded for whoever picked the destination. */
function hederaRefusalMessage(
  reason: Extract<HederaDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_missing: `Hedera destination ${address} has no Hedera account — create it (send it HBAR) and associate ${token} first`,
    not_associated: `Hedera destination ${address} is not associated with ${token} — its owner must associate it (sodax.spoke.hedera.requestAssociation)`,
    frozen: `Hedera destination ${address} is frozen for ${token} and cannot receive the release`,
    kyc_not_granted: `Hedera destination ${address} has no KYC grant for ${token} — the token's KYC authority must grant it`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

const checkHederaRecipient: RecipientCheck = async ({ config, recipient, token }) => {
  const readiness = await checkHederaDestination(config.getChainConfig(ChainKeys.HEDERA_MAINNET), {
    address: recipient,
    token,
  });
  return readiness.ready
    ? READY
    : refusal(`hedera-${readiness.reason}`, hederaRefusalMessage(readiness.reason, recipient, token));
};

/** Floor over the caller's settlement timeout: confirmations, aggregation, the NEAR submit and the hub tx outlast it. */
export const MONAD_SETTLEMENT_FLOOR_MS = 300_000;

/** How often to re-notify the relay while waiting; `/notify` is idempotent. */
export const MONAD_RENOTIFY_INTERVAL_MS = 6_000;

export const evmDelivery = {
  address,
  // Hedera alone has accounts that must opt in to a token before they can hold it.
  checkRecipient: async params => (params.chainKey === ChainKeys.HEDERA_MAINNET ? checkHederaRecipient(params) : READY),
  receiptGrant: null,
  hubRelease: {
    monad: {
      settlementFloorMs: MONAD_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: MONAD_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'EVM'>;
