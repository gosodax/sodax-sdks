/**
 * Dev wallet settings, read from the environment. Only the private key is secret; everything else
 * may be logged. See apps/demo/AGENTS.md "Dev wallet".
 */
import os from 'node:os';
import path from 'node:path';
import { parseEther } from 'viem';
import { generatePrivateKey } from 'viem/accounts';
import * as viemChains from 'viem/chains';
import { KEY_ENV } from './scan.mjs';

const DEFAULT_PORT = 9010;
const DEFAULT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
/** Allowed chain id → per-transaction native value cap, in whole native units. */
export const DEFAULT_CHAIN_CAPS = '146:40,8453:0.006,42161:0.006';

const PRIVATE_KEY_PATTERN = /^0x[0-9a-fA-F]{64}$/;

/** Parses `"<chainId>:<cap>,…"` into `{ chainId, chain, maxValueWei }[]`; throws on an unknown chain or bad cap. */
export function parseChainCaps(spec) {
  return spec
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(entry => {
      const [id, cap] = entry.split(':');
      const chainId = Number(id);
      const chain = Object.values(viemChains).find(c => c?.id === chainId);
      if (!chain) throw new Error(`Unknown chain id in SODAX_DEV_WALLET_CHAINS: ${id}`);
      if (!cap || !/^\d+(\.\d+)?$/.test(cap)) throw new Error(`Bad value cap for chain ${chainId}: ${cap}`);
      return { chainId, chain, maxValueWei: parseEther(cap) };
    });
}

/** Returns the configured key, or a fresh in-memory one when `ephemeral`; throws on a missing or malformed key. */
function resolvePrivateKey(env, { ephemeral }) {
  if (ephemeral) return generatePrivateKey();
  const key = env[KEY_ENV];
  if (!key)
    throw new Error(`${KEY_ENV} is not set. Put it in ~/.config/sodax/dev-wallet.env (see apps/demo/AGENTS.md).`);
  if (!PRIVATE_KEY_PATTERN.test(key)) throw new Error(`${KEY_ENV} must be 0x followed by 64 hex characters.`);
  return key;
}

/** Reads the whole dev wallet config from `env`. */
export function loadConfig(env, { ephemeral = false } = {}) {
  const chains = parseChainCaps(env.SODAX_DEV_WALLET_CHAINS ?? DEFAULT_CHAIN_CAPS);
  return {
    privateKey: resolvePrivateKey(env, { ephemeral }),
    port: Number(env.SODAX_DEV_WALLET_PORT ?? DEFAULT_PORT),
    origins: env.SODAX_DEV_WALLET_ORIGINS
      ? env.SODAX_DEV_WALLET_ORIGINS.split(',').map(o => o.trim())
      : DEFAULT_ORIGINS,
    chains: chains.map(c => ({
      ...c,
      rpcUrl: env[`SODAX_DEV_WALLET_RPC_${c.chainId}`] ?? c.chain.rpcUrls.default.http[0],
    })),
    auditLogPath:
      env.SODAX_DEV_WALLET_AUDIT_LOG ?? path.join(os.homedir(), '.config', 'sodax', 'dev-wallet-audit.jsonl'),
  };
}
