// One settings value for every chain type, for every feature that has settings and for the hub, written as v2 takes
// them. An entry's `.with()` takes the same value, so each case is expressed once and built both ways.
import { ChainKeys, type PartnerFee, type SodaxOptions } from '@sodax/types';
import type { ChainTypeName } from '../shared/chain/ChainEntry.js';

type ChainSettings = NonNullable<SodaxOptions['chains']>;
type FeatureSettings = Required<Pick<SodaxOptions, 'swaps' | 'moneyMarket' | 'bridge' | 'leverageYield' | 'dex'>>;

const endpoint = (name: string) => `https://settings.test/${name}`;
const pollingConfig = { pollingIntervalMs: 1234, maxTimeoutMs: 56789 };
const partnerFee = (percentage: number): PartnerFee => ({
  address: '0x5555555555555555555555555555555555555555',
  percentage,
});
const mpcChain = (name: string) => ({
  rpcUrl: endpoint(`${name}/rpc`),
  mpcRelayApiEndpoint: endpoint(`${name}/mpc-relay`),
  pollingConfig,
});

/** What v2 takes under `chains`, grouped by the chain type whose entry takes it. */
export const CHAIN_SETTINGS = {
  evm: {
    [ChainKeys.BASE_MAINNET]: { rpcUrl: endpoint('base/rpc'), pollingConfig },
    [ChainKeys.HEDERA_MAINNET]: { rpcUrl: endpoint('hedera/rpc') },
  },
  solana: {
    [ChainKeys.SOLANA_MAINNET]: { rpcUrl: endpoint('solana/rpc'), gasPrice: '777', pollingConfig },
  },
  injective: {
    [ChainKeys.INJECTIVE_MAINNET]: { rpcUrl: endpoint('injective/rpc'), gasPrice: '777inj', pollingConfig },
  },
  bitcoin: { [ChainKeys.BITCOIN_MPC_MAINNET]: mpcChain('bitcoin') },
  stellar: {
    [ChainKeys.STELLAR_MAINNET]: {
      horizonRpcUrl: endpoint('stellar/horizon'),
      sorobanRpcUrl: endpoint('stellar/soroban'),
      priorityFee: '777',
      baseFee: '888',
      pollingConfig,
    },
  },
  sui: { [ChainKeys.SUI_MAINNET]: { grpc_url: endpoint('sui/grpc'), pollingConfig } },
  near: { [ChainKeys.NEAR_MAINNET]: { rpcUrl: endpoint('near/rpc'), pollingConfig } },
  stacks: { [ChainKeys.STACKS_MAINNET]: { rpcUrl: endpoint('stacks/rpc'), pollingConfig } },
  tron: { [ChainKeys.TRON_MAINNET]: mpcChain('tron') },
  xrp: { [ChainKeys.XRP_MAINNET]: mpcChain('xrp') },
  ton: { [ChainKeys.TON_MAINNET]: mpcChain('ton') },
  zcash: { [ChainKeys.ZCASH_MAINNET]: mpcChain('zcash') },
  cardano: { [ChainKeys.CARDANO_MAINNET]: mpcChain('cardano') },
} satisfies Record<ChainTypeName, ChainSettings>;

/** What v2 takes under each of its five feature keys. */
export const FEATURE_SETTINGS = {
  swaps: { partnerFee: partnerFee(11), useBackendSubmitTx: false },
  moneyMarket: { partnerFee: partnerFee(12) },
  bridge: { partnerFee: partnerFee(13), useBackendSubmitTx: false },
  leverageYield: {
    partnerFee: partnerFee(14),
    positionFactory: '0x6666666666666666666666666666666666666666',
    useBackendSubmitTx: false,
  },
  dex: { concentratedLiquidityConfig: { defaultTickSpacing: 77 } },
} satisfies FeatureSettings;

const sonicRpcUrl = endpoint('sonic/rpc');
const walletRouter = '0x7777777777777777777777777777777777777777';

/** v2 has two places for Sonic: `hub`, and Sonic's entry under `chains`. Here both get one value for what they share. */
export const HUB_SETTINGS = {
  hub: {
    rpcUrl: sonicRpcUrl,
    pollingConfig,
    addresses: { walletRouter, assetManager: '0x8888888888888888888888888888888888888888' },
  },
  chains: {
    [ChainKeys.SONIC_MAINNET]: {
      rpcUrl: sonicRpcUrl,
      pollingConfig,
      addresses: { walletRouter, wrappedSonic: '0x9999999999999999999999999999999999999999' },
    },
  },
} satisfies Pick<SodaxOptions, 'hub' | 'chains'>;

/** Every case as the v2 options that express it, by name. */
export const V2_SETTINGS: Record<string, SodaxOptions> = {
  ...Object.fromEntries(Object.entries(CHAIN_SETTINGS).map(([name, settings]) => [name, { chains: settings }])),
  ...Object.fromEntries(Object.entries(FEATURE_SETTINGS).map(([name, settings]) => [name, { [name]: settings }])),
  hub: HUB_SETTINGS,
};
