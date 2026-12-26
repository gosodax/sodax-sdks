// Pins what each settings value makes of `sodax.instanceConfig`, as a digest per case of `settingsCases.ts`.
// The digests were recorded through the v2 option keys, before those keys moved, so they hold `.with()` and `hub`
// to what v2 produced. Re-record with RECORD_SETTINGS_FIXTURE=1 only when the packaged configuration changes.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HUB_CHAIN_KEY, sodaxConfig } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';
import type { ChainTypeName } from './shared/chain/ChainEntry.js';
import type { ConfigOverrides } from './shared/config/mergeSodaxConfig.js';
import type { FeatureSettings } from './shared/entities/FeatureEntry.js';
import { digest } from './test-utils/digest.js';
import { type Entries, untypedInstance } from './test-utils/instance.js';
import { CHAIN_SETTINGS, FEATURE_SETTINGS, HUB_SETTINGS } from './test-utils/settingsCases.js';
import recorded from './Sodax.settings.fixture.json' with { type: 'json' };

const FIXTURE_PATH = fileURLToPath(new URL('./Sodax.settings.fixture.json', import.meta.url));

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** Compiles only while each feature's settings are exactly what the configuration takes under the feature's key. */
export const FEATURE_SETTINGS_ARE_THE_CONFIGURATION_VALUES: {
  [F in keyof FeatureSettings]: Same<FeatureSettings[F], NonNullable<ConfigOverrides[F]>>;
} = { swaps: true, moneyMarket: true, bridge: true, leverageYield: true, dex: true };

const chainTypeNames = Object.keys(CHAIN_SETTINGS).filter((name): name is ChainTypeName => name in chains);
const configurableFeatures = Object.keys(FEATURE_SETTINGS).filter(
  (name): name is keyof FeatureSettings => name in FEATURE_SETTINGS,
);

/** The chain type alone with its settings, and the same among every entry: what else is listed changes nothing. */
function withChainSettings<T extends ChainTypeName>(name: T): [Entries, Entries] {
  const configured = { [name]: chains[name].with(CHAIN_SETTINGS[name]) };
  return [
    { chains: configured, features: {} },
    { chains: { ...chains, ...configured }, features },
  ];
}

function withFeatureSettings<F extends keyof FeatureSettings>(name: F): [Entries, Entries] {
  const configured = { [name]: features[name].with(FEATURE_SETTINGS[name]) };
  return [
    { chains: {}, features: configured },
    { chains, features: { ...features, ...configured } },
  ];
}

const instanceConfigOf = (entries: Entries) => digest(untypedInstance(entries).instanceConfig);
const hubInstanceConfig = () => digest(new Sodax({ chains, features, hub: HUB_SETTINGS }).instanceConfig);

describe('the instanceConfig each settings value produces', () => {
  it('has a case for every chain type', () => {
    expect(Object.keys(CHAIN_SETTINGS).sort()).toEqual(Object.keys(chains).sort());
  });

  it('is recorded for every case, and no two cases produce the same', () => {
    const trace: Record<string, string> = { 'no settings': instanceConfigOf({ chains, features }) };
    for (const name of chainTypeNames) trace[name] = instanceConfigOf(withChainSettings(name)[0]);
    for (const name of configurableFeatures) trace[name] = instanceConfigOf(withFeatureSettings(name)[0]);
    trace.hub = hubInstanceConfig();

    if (process.env.RECORD_SETTINGS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    expect(trace).toEqual(recorded);
    expect(new Set(Object.values(trace)).size).toBe(Object.keys(trace).length);
  });

  it.each(chainTypeNames)('is the same for the chain type %s listed alone and among every entry', name => {
    for (const entries of withChainSettings(name)) expect(instanceConfigOf(entries)).toBe(recorded[name]);
  });

  it.each(configurableFeatures)('is the same for the feature %s listed alone and among every entry', name => {
    for (const entries of withFeatureSettings(name)) expect(instanceConfigOf(entries)).toBe(recorded[name]);
  });

  it("is what v2 produced from `hub` and Sonic's chain settings, when an instance lists nothing", () => {
    expect(digest(new Sodax({ chains: {}, features: {}, hub: HUB_SETTINGS }).instanceConfig)).toBe(recorded.hub);
  });
});

describe("the hub and Sonic's chain settings, which `hub` sets as one", () => {
  const { hub } = sodaxConfig;
  const sonic = sodaxConfig.chains[HUB_CHAIN_KEY];
  const sharedKeys = Object.keys(hub).filter(key => key in sonic && key !== 'addresses');

  it('have equal packaged values under every key they share', () => {
    for (const key of sharedKeys) expect(Reflect.get(sonic, key), key).toEqual(Reflect.get(hub, key));
    expect(sonic.addresses.walletRouter).toBe(hub.addresses.walletRouter);
  });

  it('differ only in the keys `hub` writes to one place', () => {
    expect(Object.keys(hub).filter(key => !(key in sonic))).toEqual(['wrappedNativeToken']);
    expect(Object.keys(sonic).filter(key => !(key in hub))).toEqual([]);
    expect(Object.keys(sonic.addresses).filter(key => !(key in hub.addresses))).toEqual(['wrappedSonic']);
    expect(Object.keys(sonic.addresses).filter(key => key in hub.addresses)).toEqual(['walletRouter']);
  });

  it('sets a shared key in both places, and a key of one place there alone', () => {
    const { instanceConfig } = new Sodax({ chains: {}, features: {}, hub: HUB_SETTINGS });
    const { rpcUrl, addresses } = HUB_SETTINGS;
    const sonicAddresses = instanceConfig.chains[HUB_CHAIN_KEY].addresses;

    expect(instanceConfig.hub).toMatchObject({
      rpcUrl,
      addresses: { walletRouter: addresses?.walletRouter, assetManager: addresses?.assetManager },
    });
    expect(instanceConfig.chains[HUB_CHAIN_KEY]).toMatchObject({
      rpcUrl,
      addresses: { walletRouter: addresses?.walletRouter, wrappedSonic: addresses?.wrappedSonic },
    });
    expect(sonicAddresses).not.toHaveProperty('assetManager');
    expect(instanceConfig.hub.addresses).not.toHaveProperty('wrappedSonic');
  });
});

describe('a feature that is given a partner fee twice', () => {
  it('charges the later fee alone, also when the two are of different kinds', () => {
    const address = '0x0000000000000000000000000000000000000001';
    const swaps = features.swaps
      .with({ partnerFee: { address, amount: 1000n } })
      .with({ partnerFee: { address, percentage: 50 } });

    const { config } = new Sodax({ chains: {}, features: { swaps } });

    expect(config.swapPartnerFee).toEqual({ address, percentage: 50 });
  });
});
