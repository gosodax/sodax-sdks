import type { XrpSpokeChainConfig } from '@sodax/types';
import { bytesToHex } from 'viem';
import { decodeAccountId } from './xrp-address.js';
import { readXrpAccountRoot, readXrpBaseReserveDrops, readXrpTrustline, xrpTrustlineRoom } from './xrp-ledger.js';

/**
 * 3-char ASCII code, else the 160-bit form (ASCII left-aligned, zero-padded to 20 bytes) as rippled reports it.
 * Derived rather than looked up, so a newly listed IOU cannot miss a registry entry.
 */
export function xrpCurrencyCode(symbol: string): string {
  if (symbol.length <= 3) return symbol;
  if (symbol.length > 20) throw new Error(`XRPL currency symbol too long: ${symbol}`);
  const ascii = Uint8Array.from({ length: 20 }, (_, i) => (i < symbol.length ? symbol.charCodeAt(i) & 0xff : 0));
  // Uppercase as rippled reports it; the relay registered RLUSD as 524C5553…, so lowercase risks a compare miss.
  return bytesToHex(ascii).slice(2).toUpperCase();
}

/**
 * `address` is issuer-only (currency derived from the symbol) or `<40-hex currency>:<issuer>` for issuers of several
 * tokens; the explicit form also keeps ≤3-char tickers on their 160-bit code. Matches the relay's `XRP_TOKEN_MAP` key.
 */
export function xrpTokenRef(token: { address: string; symbol: string }): { currency: string; issuer: string } {
  const sep = token.address.indexOf(':');
  if (sep === -1) return { currency: xrpCurrencyCode(token.symbol), issuer: token.address };
  const currency = token.address.slice(0, sep).toUpperCase();
  const issuer = token.address.slice(sep + 1);
  if (!/^[0-9A-F]{40}$/.test(currency) || currency.startsWith('00')) {
    throw new Error(
      `XRPL token address "${token.address}": the currency before ':' must be 40 hex characters not starting with 00`,
    );
  }
  decodeAccountId(issuer); // throws on anything that is not a valid classic address
  return { currency, issuer };
}

/** AccountRoot flags that make rippled refuse a Payment carrying no DestinationTag, or from an unauthorized sender. */
const LSF_REQUIRE_DEST_TAG = 0x00020000;
const LSF_DEPOSIT_AUTH = 0x01000000;
/** RippleState flags for a deep freeze set by either side, which stops the holder receiving from anyone but the issuer. */
const LSF_DEEP_FREEZE = 0x02000000 | 0x04000000;
/** Issuer AccountRoot flags: holders need its authorization, or its tokens move only to and from it. */
const LSF_REQUIRE_AUTH = 0x00040000;
const LSF_GLOBAL_FREEZE = 0x00400000;
/** `TransferRate` billionths meaning no issuer transfer fee; an absent or 0 rate means none too. */
const TRANSFER_RATE_NONE = 1_000_000_000;

/**
 * Whether an XRPL account can receive a release. The relay treats an unpayable destination as TERMINAL after
 * the hub already burned the funds, so check this before withdrawing or borrowing to an XRPL address.
 */
export type XrpDestinationReadiness =
  | { ready: true }
  | {
      ready: false;
      reason:
        | 'account_not_found'
        | 'destination_tag_required'
        | 'deposit_auth'
        | 'issuer_frozen'
        | 'issuer_transfer_fee'
        | 'no_trustline'
        | 'trustline_unauthorized'
        | 'trustline_frozen'
        | 'trustline_limit';
    };

/**
 * Whether `address` can receive a release, checked before the hub burns. `maxAmount` (default `amount`) is the most
 * a solver fill can deliver, which the trustline must have room for; amounts are in the token's decimals.
 */
export async function checkXrpDestination(
  chainConfig: XrpSpokeChainConfig,
  params: { address: string; token: string; amount: bigint; maxAmount?: bigint },
): Promise<XrpDestinationReadiness> {
  const { address, token, amount, maxAmount = amount } = params;
  const { rpcUrl } = chainConfig;
  const iou =
    token === chainConfig.nativeToken
      ? undefined
      : Object.values(chainConfig.supportedTokens).find(t => t.address === token);
  if (token !== chainConfig.nativeToken && !iou) {
    throw new Error(`[XrpSpokeService.checkDestination] unknown XRPL token ${token}`);
  }
  const ref = iou ? xrpTokenRef(iou) : undefined;
  const needsTrustline = ref !== undefined && address !== ref.issuer;

  // Independent reads, so they run together; only creating an account needs one more.
  const [account, trustline] = await Promise.all([
    readXrpAccountRoot(rpcUrl, address),
    needsTrustline ? readXrpTrustline(rpcUrl, address, ref.issuer, ref.currency) : undefined,
  ]);
  if (account === undefined) {
    if (!iou && amount >= (await readXrpBaseReserveDrops(rpcUrl))) return { ready: true };
    return { ready: false, reason: 'account_not_found' };
  }
  if (account.flags & LSF_REQUIRE_DEST_TAG) return { ready: false, reason: 'destination_tag_required' };
  if (account.flags & LSF_DEPOSIT_AUTH) return { ready: false, reason: 'deposit_auth' };
  if (!iou || !trustline) return { ready: true };

  const { line, stateFlags, issuer } = trustline;
  // The relay holds a release through a global freeze, past any wait the caller can make (forever under NoFreeze).
  if (issuer.flags & LSF_GLOBAL_FREEZE) return { ready: false, reason: 'issuer_frozen' };
  const rate = issuer.transferRate;
  if (rate && rate !== TRANSFER_RATE_NONE) return { ready: false, reason: 'issuer_transfer_fee' };
  // Before `no_trustline`: a holder's own TrustSet cannot satisfy an issuer that requires authorization.
  if (issuer.flags & LSF_REQUIRE_AUTH && !line?.peer_authorized) {
    return { ready: false, reason: 'trustline_unauthorized' };
  }
  if (!line) return { ready: false, reason: 'no_trustline' };
  if (stateFlags & LSF_DEEP_FREEZE) return { ready: false, reason: 'trustline_frozen' };
  if (maxAmount > xrpTrustlineRoom(line.limit, line.balance, iou.decimals)) {
    return { ready: false, reason: 'trustline_limit' };
  }
  return { ready: true };
}
