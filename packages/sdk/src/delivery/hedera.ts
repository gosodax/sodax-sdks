import type { Address, HederaSpokeChainConfig } from '@sodax/types';
import { isAddress } from 'viem';

/** Hedera's public mainnet mirror node, used when the chain config names none. */
export const HEDERA_DEFAULT_MIRROR_NODE_URL = 'https://mainnet-public.mirrornode.hedera.com';

/** Per-request budget for a mirror-node read. */
const MIRROR_TIMEOUT_MS = 15_000;

/**
 * Whether a Hedera account can receive an HTS token from a release, and if not, why. Only an existing association
 * counts: an automatic one costs more gas than the relay's delivery provides.
 */
export type HederaDestinationReadiness =
  | { ready: true }
  | { ready: false; reason: 'account_missing' | 'not_associated' | 'frozen' | 'kyc_not_granted' };

type MirrorTokenRelationship = { tokenId: string; freezeStatus: unknown; kycStatus: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readRelationships(body: unknown): MirrorTokenRelationship[] {
  const tokens = isRecord(body) && Array.isArray(body.tokens) ? body.tokens : [];
  return tokens.flatMap(t =>
    isRecord(t) && typeof t.token_id === 'string'
      ? [{ tokenId: t.token_id, freezeStatus: t.freeze_status, kycStatus: t.kyc_status }]
      : [],
  );
}

/**
 * The `0.0.N` id of an HTS token from its long-zero EVM address, or `undefined` for any other address
 * (a plain ERC-20 contract, which needs no association).
 */
export function hederaTokenId(address: string): string | undefined {
  if (!isAddress(address, { strict: false })) return undefined;
  const value = BigInt(address);
  if (value === 0n || value >> 64n !== 0n) return undefined;
  return `0.0.${value}`;
}

function isListed(chainConfig: HederaSpokeChainConfig, token: string): boolean {
  const lower = token.toLowerCase();
  return (
    lower === chainConfig.nativeToken.toLowerCase() ||
    Object.values(chainConfig.supportedTokens).some(t => t.address.toLowerCase() === lower)
  );
}

/** A listed non-native HTS token, with its `0.0.N` id, or `undefined`. */
export function findHederaHtsToken(
  chainConfig: HederaSpokeChainConfig,
  token: string,
): { id: string; address: Address } | undefined {
  if (token.toLowerCase() === chainConfig.nativeToken.toLowerCase() || !isListed(chainConfig, token)) return undefined;
  const id = hederaTokenId(token);
  return id !== undefined && isAddress(token, { strict: false }) ? { id, address: token } : undefined;
}

/** GET a mirror-node path; `undefined` on 404, a throw on any other failure. */
async function mirror(chainConfig: HederaSpokeChainConfig, path: string): Promise<unknown> {
  const base = (chainConfig.mirrorNodeUrl ?? HEDERA_DEFAULT_MIRROR_NODE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MIRROR_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}${path}`, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`hedera mirror node ${path}: HTTP ${res.status}`);
    return await res.json();
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`hedera mirror node ${path}: timed out after ${MIRROR_TIMEOUT_MS}ms`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether `address` can receive `token` from a release, checked before the hub burns it: an HTS token needs an
 * existing association, no freeze, and KYC where the token requires it.
 *
 * @throws On a token outside the Hedera list or a failed mirror-node read.
 */
export async function checkHederaDestination(
  chainConfig: HederaSpokeChainConfig,
  params: { address: string; token: string },
): Promise<HederaDestinationReadiness> {
  const { address, token } = params;
  if (!isAddress(address, { strict: false })) {
    throw new Error(`[HederaSpokeService.checkDestination] invalid Hedera EVM address ${address}`);
  }
  if (!isListed(chainConfig, token)) {
    throw new Error(`[HederaSpokeService.checkDestination] unknown Hedera token ${token}`);
  }
  const hts = findHederaHtsToken(chainConfig, token);
  if (hts === undefined) return { ready: true };

  const [account, relationships] = await Promise.all([
    mirror(chainConfig, `/api/v1/accounts/${address}`),
    mirror(chainConfig, `/api/v1/accounts/${address}/tokens?token.id=${hts.id}`),
  ]);
  if (!isRecord(account) || account.deleted === true) return { ready: false, reason: 'account_missing' };

  const relationship = readRelationships(relationships).find(t => t.tokenId === hts.id);
  if (!relationship) return { ready: false, reason: 'not_associated' };
  if (relationship.freezeStatus === 'FROZEN') return { ready: false, reason: 'frozen' };
  if (relationship.kycStatus === 'REVOKED') return { ready: false, reason: 'kyc_not_granted' };
  return { ready: true };
}
