import 'dotenv/config';

import { formatUnits, parseUnits } from 'viem';
import {
  ChainKeys,
  type GetWalletProviderType,
  type MoneyMarketSupplyParams,
  type MoneyMarketWithdrawParams,
  moneyMarketSupportedTokens,
  Sodax,
  type SpokeChainKey,
} from '@sodax/sdk';
import { InjectiveWalletProvider, StellarWalletProvider } from '@sodax/wallet-sdk-core';
import { chains, features } from '@sodax/sdk/all';

/**
 * Money-market round trip from a spoke chain against mainnet, through the high-level `sodax.moneyMarket` API.
 * Covers the intent-relay spokes whose SDKs were slimmed in v3: Stellar and Injective.
 *
 *   cd apps/node && pnpm spoke-mm <stellar|injective> <endpoint> [--token <symbol>] [--amount <decimal>]
 *
 * Endpoints:
 *   hub       — print the spoke address and derived hub wallet (no funds)
 *   supply    — spoke→hub: deposit and supply into the money market, wait for the relay   [spends funds]
 *   withdraw  — hub→spoke: withdraw a supplied amount back to the spoke address             [spends gas]
 *
 * Keys: STELLAR_PRIVATE_KEY (S… secret) for Stellar; EVM_PRIVATE_KEY for Injective, whose inj1 address is
 * derived from the same secp256k1 key. Defaults: the chain's native token (XLM, INJ) and amount 1.
 */

const argv = process.argv.slice(2);
const [chain, endpoint = 'hub'] = argv;
const arg = (name: string, fallback: string): string => {
  const i = argv.indexOf(name);
  return i >= 0 ? (argv[i + 1] ?? fallback) : fallback;
};

const sodax = new Sodax({ chains, features });
const log = (...a: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} environment variable is required`);
  return value;
}

function requireEvmKey(): string {
  const key = requireEnv('EVM_PRIVATE_KEY');
  // Checked here because the Injective key parser echoes a malformed key in its error.
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('EVM_PRIVATE_KEY must be 0x followed by 64 hex characters');
  return key;
}

async function run<K extends SpokeChainKey>(
  chainKey: K,
  walletProvider: GetWalletProviderType<K>,
  defaultSymbol: string,
): Promise<void> {
  const symbol = arg('--token', defaultSymbol);
  const token = moneyMarketSupportedTokens[chainKey].find(t => t.symbol === symbol);
  if (!token) throw new Error(`--token ${symbol} is not a ${chainKey} money-market token`);
  const amount = parseUnits(arg('--amount', '1'), token.decimals);

  const srcAddress = await walletProvider.getWalletAddress();
  log('address   :', srcAddress);
  log('hubWallet :', await sodax.hubProvider.getUserHubWalletAddress(srcAddress, chainKey));
  if (endpoint === 'hub') return;

  log(`${endpoint} ${formatUnits(amount, token.decimals)} ${token.symbol} on ${chainKey}`);
  const common = { srcChainKey: chainKey, srcAddress, token: token.address, amount };

  if (endpoint === 'supply' || endpoint === 'withdraw') {
    const params: MoneyMarketSupplyParams<K> | MoneyMarketWithdrawParams<K> = { ...common, action: endpoint };
    // Also covers a missing Stellar trustline, which must exist before a withdraw can land.
    const allowance = await sodax.moneyMarket.isAllowanceValid({ params });
    if (!allowance.ok) throw allowance.error;
    if (!allowance.value) {
      const approval = await sodax.moneyMarket.approve({ params, walletProvider });
      if (!approval.ok) throw approval.error;
      log('approved  :', approval.value);
    }
    const result =
      params.action === 'supply'
        ? await sodax.moneyMarket.supply({ params, walletProvider })
        : await sodax.moneyMarket.withdraw({ params, walletProvider });
    if (!result.ok) throw result.error;
    log(`${endpoint.toUpperCase()} ✓`, result.value);
    return;
  }

  throw new Error(`unknown endpoint "${endpoint}" (hub|supply|withdraw)`);
}

async function main(): Promise<void> {
  if (chain === 'stellar') {
    const secret = requireEnv('STELLAR_PRIVATE_KEY');
    // The provider types the key as Hex but reads an S… secret and strips a leading 0x.
    const privateKey: `0x${string}` = secret.startsWith('0x') ? `0x${secret.slice(2)}` : `0x${secret}`;
    const walletProvider = new StellarWalletProvider({ type: 'PRIVATE_KEY', privateKey, network: 'PUBLIC' });
    return run(ChainKeys.STELLAR_MAINNET, walletProvider, 'XLM');
  }
  if (chain === 'injective') {
    const walletProvider = new InjectiveWalletProvider({
      secret: { privateKey: requireEvmKey() },
      chainId: 'injective-1',
      network: 'mainnet',
    });
    return run(ChainKeys.INJECTIVE_MAINNET, walletProvider, 'INJ');
  }
  throw new Error('usage: pnpm spoke-mm <stellar|injective> <hub|supply|withdraw> [--token <symbol>] [--amount <n>]');
}

main().catch((e: unknown) => {
  console.error('\n✗ FAILED:', e instanceof Error ? e.message : e);
  process.exit(1);
});
