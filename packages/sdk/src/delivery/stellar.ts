import { ChainKeys } from '@sodax/types';
import type { Delivery, ReceiptGrantRead, RecipientCheck } from './Delivery.js';
import { READY, refusal } from './recipient.js';
import { stellarAddress } from './stellar-address.js';
import {
  checkStellarDestination,
  hasStellarTrustlineRoom,
  type StellarDestinationReadiness,
} from './stellar-destination.js';

/** Why a Stellar release to `address` would be refused, worded for whoever picked the destination. */
function refusalMessage(
  reason: Extract<StellarDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_not_found: `Stellar destination ${address} does not exist — fund it with the XLM base reserve first (and add a trustline for a non-XLM asset)`,
    no_trustline: `Stellar destination ${address} has no trustline for ${token} — its owner must set one up (sodax.spoke.stellar.requestTrustline)`,
    trustline_unauthorized: `Stellar destination ${address} is not authorized by the issuer to hold ${token} — the issuer must authorize its trustline`,
    trustline_limit: `Stellar destination ${address} trustline limit for ${token} is too low for this amount — its owner must raise it (sodax.spoke.stellar.requestTrustline)`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

const checkRecipient: RecipientCheck = async ({ config, recipient, token, amount, maxAmount }) => {
  const destination = stellarAddress.decode(recipient);
  const readiness = await checkStellarDestination(config.getChainConfig(ChainKeys.STELLAR_MAINNET), {
    address: destination,
    token,
    amount: maxAmount ?? amount,
  });
  return readiness.ready
    ? READY
    : refusal(`stellar-${readiness.reason}`, refusalMessage(readiness.reason, destination, token));
};

const receiptGrant: ReceiptGrantRead = async ({ config, owner, token, amount }) => {
  const granted = await hasStellarTrustlineRoom(config.getChainConfig(ChainKeys.STELLAR_MAINNET), {
    address: owner,
    token,
    amount,
  });
  if (granted === undefined) config.logger.error(`No token balances found for token: ${token}`);
  return granted ?? false;
};

export const stellarDelivery = {
  address: stellarAddress,
  checkRecipient,
  receiptGrant,
  hubRelease: {},
} satisfies Delivery<'STELLAR'>;
