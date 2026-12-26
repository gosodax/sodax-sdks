import { ChainKeys } from '@sodax/types';
import type { Delivery, RecipientCheck } from './Delivery.js';
import { READY, refusal } from './recipient.js';
import { xrpAddress } from './xrp-address.js';
import { checkXrpDestination, type XrpDestinationReadiness } from './xrp-destination.js';

/** Why an XRPL release to `address` would be refused, worded for whoever picked the destination. */
function refusalMessage(
  reason: Extract<XrpDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_not_found: `XRPL destination ${address} does not exist — fund it with the XRP base reserve first (and add a trustline for an IOU)`,
    destination_tag_required: `XRPL destination ${address} requires a destination tag, which a release cannot carry — use an account without one`,
    deposit_auth: `XRPL destination ${address} has Deposit Authorization enabled and would refuse the release`,
    issuer_frozen: `XRPL token ${token} is globally frozen by its issuer, so a release of it cannot be paid`,
    issuer_transfer_fee: `XRPL token ${token} carries an issuer transfer fee, which a release cannot pay`,
    no_trustline: `XRPL destination ${address} has no trustline for ${token} — its owner must set one up (sodax.spoke.xrp.requestTrustline)`,
    trustline_unauthorized: `XRPL destination ${address} is not yet authorized by the issuer to hold ${token} — the issuer must authorize its trustline`,
    trustline_frozen: `XRPL destination ${address} trustline for ${token} is deep-frozen and cannot receive the release`,
    trustline_limit: `XRPL destination ${address} trustline limit for ${token} is too low for this amount — its owner must raise it (sodax.spoke.xrp.requestTrustline)`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

const checkRecipient: RecipientCheck = async ({ config, recipient, token, amount, maxAmount }) => {
  const destination = xrpAddress.decode(recipient);
  const readiness = await checkXrpDestination(config.getChainConfig(ChainKeys.XRP_MAINNET), {
    address: destination,
    token,
    amount,
    maxAmount,
  });
  return readiness.ready
    ? READY
    : refusal(`xrpl-${readiness.reason}`, refusalMessage(readiness.reason, destination, token));
};

/** Floor over the caller's settlement timeout: aggregation, the NEAR submit and the hub tx (and a release) must still clear. */
export const XRP_SETTLEMENT_FLOOR_MS = 300_000;

/** Relay re-notify interval while waiting for a deposit — a couple of ledger closes. */
export const XRP_RENOTIFY_INTERVAL_MS = 6_000;

export const xrpDelivery = {
  address: xrpAddress,
  checkRecipient: checkRecipient,
  receiptGrant: null,
  hubRelease: {
    xrp: {
      settlementFloorMs: XRP_SETTLEMENT_FLOOR_MS,
      renotifyIntervalMs: XRP_RENOTIFY_INTERVAL_MS,
    },
  },
} satisfies Delivery<'XRP'>;
