import type { TxPollingConfig } from '../shared/shared.js';
import type { SodaxLoggerOption } from '../shared/logger.js';
import type { AnalyticsOption } from '../shared/analytics.js';
import {
  apiConfig,
  solverConfig,
  relayConfig,
  type ApiConfig,
  type SolverConfig,
  type RelayConfig,
} from '../common/constants.js';
import type { MoneyMarketDefaultConfig, MoneyMarketOptions, PartnerFee, Prettify } from '../common/common.js';
import { moneyMarketConfig } from '../moneyMarket/moneyMarket.js';
import { dexConfig, type DexDefaultConfig } from '../dex/dex.js';
import { swapsConfig, type SwapsDefaultConfig, type SwapsOptions } from '../swap/swap.js';
import {
  leverageYieldConfig,
  type LeverageYieldDefaultConfig,
  type LeverageYieldOptions,
} from '../leverageYield/leverageYield.js';
import {
  spokeChainConfig,
  type HubConfig,
  hubConfig,
  type SpokeChainConfig,
  type SpokeChainKey,
} from '../chains/chains.js';

export type EvmSharedChainConfig = TxPollingConfig & {
  rpcUrl: string;
};

export type StellarSharedChainConfig = TxPollingConfig & {
  horizonRpcUrl: string;
  sorobanRpcUrl: string;
};

export type BitcoinSharedChainConfig = TxPollingConfig & {
  rpcUrl: string;
};

export type BridgeConfig = Prettify<BridgeDefaultConfig & BridgeOptions>;

export type BridgeOptions = {
  partnerFee?: PartnerFee; // overrides the global partner fee
  /** Route `bridge()` via backend submit-tx (default `true`; `false` = client-side relay). Client-side only.
   * Omitted means the default, not off: read the effective value via `sodax.config.bridgeUseBackendSubmitTx`. */
  useBackendSubmitTx?: boolean;
};

export type BridgeDefaultConfig = {}; // kept for future extension

export const bridgeConfig = {} satisfies BridgeDefaultConfig;

export type SodaxOptionalConfig = {
  logger?: SodaxLoggerOption;
  analytics?: AnalyticsOption; // off by default; client-side only, never from backend config
  fee?: PartnerFee;
  /** Sent as `x-api-key`; client-side only. Overridable per request via `sodax.api.*` and swap()/bridge() submit-tx legs;
   * legacy solver requests use this key only. Browser-bundled keys are public. */
  apiKey?: string;
  swaps?: SwapsOptions;
  moneyMarket?: MoneyMarketOptions;
  bridge?: BridgeOptions;
  leverageYield?: LeverageYieldOptions;
};

export type SodaxConfig = Prettify<SodaxDefaultConfig & SodaxOptionalConfig>;

/** Also the shape of backend API config responses. */
export type SodaxDefaultConfig = {
  chains: Record<SpokeChainKey, SpokeChainConfig>;
  swaps: SwapsDefaultConfig;
  moneyMarket: MoneyMarketDefaultConfig;
  bridge: BridgeDefaultConfig;
  dex: DexDefaultConfig;
  leverageYield: LeverageYieldDefaultConfig; // deployed ERC-4626 vaults on Sonic
  hub: HubConfig;
  api: ApiConfig;
  solver: SolverConfig;
  relay: RelayConfig;
};

export const sodaxConfig = {
  chains: spokeChainConfig,
  swaps: swapsConfig,
  moneyMarket: moneyMarketConfig,
  bridge: bridgeConfig,
  dex: dexConfig,
  leverageYield: leverageYieldConfig,
  hub: hubConfig,
  api: apiConfig,
  solver: solverConfig,
  relay: relayConfig,
} satisfies SodaxDefaultConfig;
