// One settings value for every chain type, for every feature that has settings and for the hub. The chain and
// feature values are what v2 took under its option keys and what `.with()` of an entry takes now.
import { ChainKeys, type HttpUrl, type PartnerFee } from '@sodax/types';
import type { HubSettings } from '../Sodax.js';
import type { ChainSettings, ChainTypeName } from '../shared/chain/ChainEntry.js';
import type { FeatureSettings } from '../shared/entities/FeatureEntry.js';

const endpoint = (name: string): HttpUrl => `https://settings.test/${name}`;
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
export const CHAIN_SETTINGS: { readonly [T in ChainTypeName]: ChainSettings<T> } = {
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
};

/** What v2 takes under each of its five feature keys. */
export const FEATURE_SETTINGS: FeatureSettings = {
  swaps: { partnerFee: partnerFee(11), useBackendSubmitTx: false },
  moneyMarket: { partnerFee: partnerFee(12) },
  bridge: { partnerFee: partnerFee(13), useBackendSubmitTx: false },
  leverageYield: {
    partnerFee: partnerFee(14),
    positionFactory: '0x6666666666666666666666666666666666666666',
    useBackendSubmitTx: false,
  },
  dex: { concentratedLiquidityConfig: { defaultTickSpacing: 77 } },
};

/** One value for the hub. v2 took its keys in two places: `hub`, and Sonic's entry under `chains`. */
export const HUB_SETTINGS: HubSettings = {
  rpcUrl: endpoint('sonic/rpc'),
  pollingConfig,
  addresses: {
    walletRouter: '0x7777777777777777777777777777777777777777',
    assetManager: '0x8888888888888888888888888888888888888888',
    wrappedSonic: '0x9999999999999999999999999999999999999999',
  },
};
