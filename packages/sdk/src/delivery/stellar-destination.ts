import type { StellarSpokeChainConfig } from '@sodax/types';
import * as v from 'valibot';
import { isStellarContract, stellarBaseAccount } from './stellar-address.js';

export type StellarDestinationReadiness =
  | { ready: true }
  | { ready: false; reason: 'account_not_found' | 'no_trustline' | 'trustline_unauthorized' | 'trustline_limit' };

type StellarTrustlineConfig = StellarSpokeChainConfig['trustlineConfigs'][number];

/** The part of a Horizon account that says which assets it can hold. */
const HorizonAccount = v.object({
  balances: v.array(
    v.object({
      asset_code: v.optional(v.string()),
      asset_issuer: v.optional(v.string()),
      balance: v.string(),
      limit: v.optional(v.string()),
      is_authorized: v.optional(v.boolean()),
    }),
  ),
});
type HorizonBalance = v.InferOutput<typeof HorizonAccount>['balances'][number];

export function parseToStroops(amount: string): bigint {
  // 1 XLM = 1e7 stroops.
  return BigInt(Math.round(Number.parseFloat(amount) * 1e7));
}

/** Native XLM and legacy bnUSD are exempt, so they need no subentry reserve. */
export function stellarRequiresTrustline(chainConfig: StellarSpokeChainConfig, token: string): boolean {
  const normalized = token.toLowerCase();
  if (normalized === chainConfig.nativeToken.toLowerCase()) return false;
  const legacyBnUSD = chainConfig.supportedTokens.legacybnUSD;
  return legacyBnUSD === undefined || normalized !== legacyBnUSD.address.toLowerCase();
}

export function stellarTrustlineConfigFor(chainConfig: StellarSpokeChainConfig, token: string): StellarTrustlineConfig {
  const trustlineConfig = chainConfig.trustlineConfigs.find(
    config => config.contractId.toLowerCase() === token.toLowerCase(),
  );
  if (!trustlineConfig) {
    throw new Error(`Trustline config not found for token: ${token}`);
  }
  return trustlineConfig;
}

/** The line of `balances` for the asset `trustlineConfig` names. */
export function findStellarTrustline<Line extends { balance: string }>(
  trustlineConfig: StellarTrustlineConfig,
  balances: readonly Line[],
): Line | undefined {
  const named = (value: unknown, name: string): boolean =>
    typeof value === 'string' && value.toLowerCase() === name.toLowerCase();
  return balances.find(
    balance =>
      'asset_code' in balance &&
      'asset_issuer' in balance &&
      named(balance.asset_code, trustlineConfig.assetCode) &&
      named(balance.asset_issuer, trustlineConfig.assetIssuer),
  );
}

/** How much more of its asset a line can hold, in stroops. */
export function stellarTrustlineRoom(line: { limit?: string; balance: string }): bigint {
  if (line.limit === undefined) throw new Error('Stellar trustline has no limit');
  return parseToStroops(line.limit) - parseToStroops(line.balance);
}

/** The account's balance lines from Horizon, or `undefined` for an account that does not exist. */
async function readBalances(horizonUrl: string, accountId: string): Promise<HorizonBalance[] | undefined> {
  // The account goes into the path, so a Horizon URL keeps its own path and its query, such as an API key.
  const url = new URL(horizonUrl);
  const ownSegments = url.pathname.split('/').filter(segment => segment.length > 0);
  url.pathname = [...ownSegments, 'accounts', encodeURIComponent(accountId)].join('/');
  const res = await fetch(url.href);
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Horizon account ${accountId}: HTTP ${res.status}`);
  return v.parse(HorizonAccount, await res.json()).balances;
}

/**
 * Whether `address` can receive `amount` of `token` from a release, checked before the hub burns it. A classic
 * account must exist and, for a trustline token, hold an authorized line with room; a contract or custom token needs neither.
 *
 * @throws On a token without trustline config or a failed Horizon read.
 */
export async function checkStellarDestination(
  chainConfig: StellarSpokeChainConfig,
  { address, token, amount }: { address: string; token: string; amount: bigint },
): Promise<StellarDestinationReadiness> {
  if (isStellarContract(address)) return { ready: true };
  const isNative = token.toLowerCase() === chainConfig.nativeToken.toLowerCase();
  // A custom Soroban token (legacy bnUSD) keeps balances in contract storage, so it needs no classic account.
  if (!isNative && !stellarRequiresTrustline(chainConfig, token)) return { ready: true };
  const trustlineConfig = isNative ? undefined : stellarTrustlineConfigFor(chainConfig, token);
  // A muxed account is a label on its base account, which is the one that exists and holds the lines.
  const balances = await readBalances(chainConfig.horizonRpcUrl, stellarBaseAccount(address));
  if (!balances) return { ready: false, reason: 'account_not_found' };
  // Native XLM needs only the account.
  if (!trustlineConfig) return { ready: true };

  const line = findStellarTrustline(trustlineConfig, balances);
  if (!line) return { ready: false, reason: 'no_trustline' };
  if (line.is_authorized === false) return { ready: false, reason: 'trustline_unauthorized' };
  if (stellarTrustlineRoom(line) < amount) return { ready: false, reason: 'trustline_limit' };
  return { ready: true };
}

/**
 * Whether the trustline of `address` for `token` has room for `amount`: `true` for a token that needs no trustline,
 * `undefined` for an account without the line.
 *
 * @throws On a token without trustline config, an account that does not exist or a failed Horizon read.
 */
export async function hasStellarTrustlineRoom(
  chainConfig: StellarSpokeChainConfig,
  { address, token, amount }: { address: string; token: string; amount: bigint },
): Promise<boolean | undefined> {
  if (!stellarRequiresTrustline(chainConfig, token)) return true;
  const trustlineConfig = stellarTrustlineConfigFor(chainConfig, token);
  const balances = await readBalances(chainConfig.horizonRpcUrl, address);
  if (!balances) throw new Error(`Stellar account ${address} does not exist`);
  const line = findStellarTrustline(trustlineConfig, balances);
  return line && stellarTrustlineRoom(line) >= amount;
}
