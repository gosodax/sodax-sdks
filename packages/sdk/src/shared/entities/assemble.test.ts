import { ChainKeys, spokeChainConfig } from '@sodax/types';
import { describe, expect, it, vi } from 'vitest';
import { chains, features } from '../../all.js';
import { BitcoinSpokeService } from '../../chains/bitcoin/BitcoinSpokeService.js';
import { CardanoSpokeService } from '../../chains/cardano/CardanoSpokeService.js';
import { EvmSpokeService } from '../../chains/evm/EvmSpokeService.js';
import { HederaSpokeService } from '../../chains/evm/HederaSpokeService.js';
import { MonadSpokeService } from '../../chains/evm/MonadSpokeService.js';
import { InjectiveSpokeService } from '../../chains/injective/InjectiveSpokeService.js';
import { NearSpokeService } from '../../chains/near/NearSpokeService.js';
import { SolanaSpokeService } from '../../chains/solana/SolanaSpokeService.js';
import { StacksSpokeService } from '../../chains/stacks/StacksSpokeService.js';
import { StellarSpokeService } from '../../chains/stellar/StellarSpokeService.js';
import { SuiSpokeService } from '../../chains/sui/SuiSpokeService.js';
import { TonSpokeService } from '../../chains/ton/TonSpokeService.js';
import { TronSpokeService } from '../../chains/tron/TronSpokeService.js';
import { XrpSpokeService } from '../../chains/xrp/XrpSpokeService.js';
import { ZcashSpokeService } from '../../chains/zcash/ZcashSpokeService.js';
import { BridgeService } from '../../features/bridge/BridgeService.js';
import { DexService } from '../../features/dex/DexService.js';
import { LeverageYieldService } from '../../features/leverageYield/LeverageYieldService.js';
import { MigrationService } from '../../features/migration/MigrationService.js';
import { MoneyMarketService } from '../../features/moneyMarket/MoneyMarketService.js';
import { PartnerService } from '../../features/partners/PartnerService.js';
import { RecoveryService } from '../../features/recovery/RecoveryService.js';
import { SponsoringService } from '../../features/sponsoring/SponsoringService.js';
import { StakingService } from '../../features/staking/StakingService.js';
import { SwapService } from '../../features/swaps/SwapService.js';
import { expectOk } from '../../test-utils/result.js';
import type { ChainServices, ChainTypeName } from '../chain/ChainEntry.js';
import { type Entries, assemble } from './assemble.js';
import type { FeatureName, FeatureServices } from './FeatureEntry.js';

type ClassOf<Service> = abstract new (...args: never[]) => Service;

/** Every chain service on `sodax.spoke`: its class, and the chain type whose entry brings it. */
const CHAIN_SERVICES: { readonly [S in keyof ChainServices]: [ClassOf<ChainServices[S]>, ChainTypeName] } = {
  evm: [EvmSpokeService, 'evm'],
  hedera: [HederaSpokeService, 'evm'],
  monad: [MonadSpokeService, 'evm'],
  injective: [InjectiveSpokeService, 'injective'],
  sui: [SuiSpokeService, 'sui'],
  solana: [SolanaSpokeService, 'solana'],
  stellar: [StellarSpokeService, 'stellar'],
  bitcoin: [BitcoinSpokeService, 'bitcoin'],
  near: [NearSpokeService, 'near'],
  stacks: [StacksSpokeService, 'stacks'],
  tron: [TronSpokeService, 'tron'],
  xrp: [XrpSpokeService, 'xrp'],
  ton: [TonSpokeService, 'ton'],
  zcash: [ZcashSpokeService, 'zcash'],
  cardano: [CardanoSpokeService, 'cardano'],
};

const FEATURE_SERVICES: { readonly [F in FeatureName]: ClassOf<FeatureServices[F]> } = {
  swaps: SwapService,
  moneyMarket: MoneyMarketService,
  dex: DexService,
  migration: MigrationService,
  bridge: BridgeService,
  staking: StakingService,
  partners: PartnerService,
  recovery: RecoveryService,
  leverageYield: LeverageYieldService,
  sponsoring: SponsoringService,
};

const SETS: Record<string, Entries> = {
  'every entry': { chains, features },
  'the EVM entry and the swaps entry': { chains: { evm: chains.evm }, features: { swaps: features.swaps } },
  'no entry': { chains: {}, features: {} },
};

const SONIC = ChainKeys.SONIC_MAINNET;
const USER = '0x1111111111111111111111111111111111111111';

describe.each(Object.entries(SETS))('an instance built from %s', (_name, entries) => {
  const instance = assemble(undefined, entries);

  it.each(Object.entries(CHAIN_SERVICES))(
    'has sodax.spoke.%s exactly when its chain type was given',
    (name, expected) => {
      const [serviceClass, chainType] = expected;
      const read = () => Reflect.get(instance.spoke, name);
      if (chainType in entries.chains) expect(read()).toBeInstanceOf(serviceClass);
      else
        expect(read).toThrow(
          `sodax.spoke.${name} was read, and this instance was not given the chain type "${chainType}".`,
        );
    },
  );

  it.each(Object.entries(FEATURE_SERVICES))('has sodax.%s exactly when its feature was given', (name, serviceClass) => {
    const read = () => Reflect.get(instance, name);
    if (name in entries.features) expect(read()).toBeInstanceOf(serviceClass);
    else expect(read).toThrow(`sodax.${name} was read, and this instance was not given the feature "${name}".`);
  });

  it('lists only what it was given, so copying or printing it reads nothing that throws', () => {
    const given = Object.entries(CHAIN_SERVICES).filter(([, [, chainType]]) => chainType in entries.chains);
    expect(Object.keys(instance.spoke)).toEqual(expect.arrayContaining(['sonic', ...given.map(([name]) => name)]));
    expect(Object.keys(instance.spoke).filter(name => name in CHAIN_SERVICES)).toHaveLength(given.length);
    expect(
      Object.keys(instance)
        .filter(name => name in FEATURE_SERVICES)
        .sort(),
    ).toEqual(Object.keys(entries.features).sort());
    expect(() => ({ ...instance, spoke: { ...instance.spoke } })).not.toThrow();
  });

  it('reads a balance on the hub', async () => {
    const getBalance = vi.spyOn(instance.spoke.sonic.publicClient, 'getBalance').mockResolvedValueOnce(1_234n);
    const balance = await instance.spoke.getWalletBalance({
      srcChainKey: SONIC,
      srcAddress: USER,
      token: spokeChainConfig[SONIC].supportedTokens.S,
    });
    expect(expectOk(balance)).toBe(1_234n);
    expect(getBalance).toHaveBeenCalledWith({ address: USER });
  });

  it("serves the hub's chain key, and a spoke chain key exactly when its chain type was given", () => {
    expect(instance.spoke.ask(SONIC).approval).not.toBeNull();
    const evmIsGiven = 'evm' in entries.chains;
    expect(instance.spoke.ask(ChainKeys.BASE_MAINNET).approval === null).toBe(!evmIsGiven);
    const stellarIsGiven = 'stellar' in entries.chains;
    expect(instance.spoke.ask(ChainKeys.STELLAR_MAINNET).approval === null).toBe(!stellarIsGiven);
  });
});

describe('a feature that cannot work without a chain type', () => {
  it('refuses to be built without it, naming the entry to give', () => {
    expect(() => assemble(undefined, { chains: {}, features: { sponsoring: features.sponsoring } })).toThrow(
      'The feature "sponsoring" needs the chain type "stellar": give its entry in chains.',
    );
  });

  it('is built with it', () => {
    const instance = assemble(undefined, {
      chains: { stellar: chains.stellar },
      features: { sponsoring: features.sponsoring },
    });
    expect(instance.sponsoring).toBeInstanceOf(SponsoringService);
  });
});
