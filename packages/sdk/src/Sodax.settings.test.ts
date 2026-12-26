// Pins what each settings value makes of `sodax.instanceConfig`, as a digest per case of `settingsCases.ts`.
// The recording was made through the v2 option keys, and `.with()` of the entry a value belongs to is held to it.
// Re-record with RECORD_SETTINGS_FIXTURE=1 only when a change of the packaged configuration is intended.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SodaxOptions } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';
import type { ChainTypeName } from './shared/chain/ChainEntry.js';
import type { FeatureSettings } from './shared/entities/FeatureEntry.js';
import { type Entries, assemble } from './shared/entities/assemble.js';
import { digest } from './test-utils/digest.js';
import { CHAIN_SETTINGS, FEATURE_SETTINGS, V2_SETTINGS } from './test-utils/settingsCases.js';
import recorded from './Sodax.settings.fixture.json' with { type: 'json' };

const FIXTURE_PATH = fileURLToPath(new URL('./Sodax.settings.fixture.json', import.meta.url));
const NO_SETTINGS = 'no settings';

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** Compiles only while each feature's settings are exactly what v2 took under the feature's key. */
export const FEATURE_SETTINGS_ARE_THE_V2_VALUES: {
  [F in keyof FeatureSettings]: Same<FeatureSettings[F], NonNullable<SodaxOptions[F]>>;
} = { swaps: true, moneyMarket: true, bridge: true, leverageYield: true, dex: true };

const chainTypeNames = Object.keys(CHAIN_SETTINGS).filter((name): name is ChainTypeName => name in chains);
const configurableFeatures = Object.keys(FEATURE_SETTINGS).filter(
  (name): name is keyof FeatureSettings => name in FEATURE_SETTINGS,
);

/** The chain type alone with its settings, and the same among every entry: what else is listed changes nothing. */
function withChainSettings<T extends ChainTypeName>(name: T): Entries[] {
  const configured = { [name]: chains[name].with(CHAIN_SETTINGS[name]) };
  return [
    { chains: configured, features: {} },
    { chains: { ...chains, ...configured }, features },
  ];
}

function withFeatureSettings<F extends keyof FeatureSettings>(name: F): Entries[] {
  const configured = { [name]: features[name].with(FEATURE_SETTINGS[name]) };
  return [
    { chains: {}, features: configured },
    { chains, features: { ...features, ...configured } },
  ];
}

describe('the instanceConfig each settings value produces', () => {
  it('has a case for every chain type', () => {
    expect(Object.keys(CHAIN_SETTINGS).sort()).toEqual(Object.keys(chains).sort());
  });

  it('equals the recorded one through the v2 option keys, and no two cases produce the same', () => {
    const trace: Record<string, string> = { [NO_SETTINGS]: digest(new Sodax().instanceConfig) };
    for (const [name, options] of Object.entries(V2_SETTINGS)) trace[name] = digest(new Sodax(options).instanceConfig);

    if (process.env.RECORD_SETTINGS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    expect(trace).toEqual(recorded);
    expect(new Set(Object.values(trace)).size).toBe(Object.keys(trace).length);
  });

  it.each(chainTypeNames)('equals the recorded one through .with() of the chain type %s', name => {
    for (const entries of withChainSettings(name)) {
      expect(digest(assemble(undefined, entries).instanceConfig)).toBe(recorded[name]);
    }
  });

  it.each(configurableFeatures)('equals the recorded one through .with() of the feature %s', name => {
    for (const entries of withFeatureSettings(name)) {
      expect(digest(assemble(undefined, entries).instanceConfig)).toBe(recorded[name]);
    }
  });

  it('is the packaged configuration itself when no entry has settings', () => {
    expect(digest(assemble(undefined, { chains, features }).instanceConfig)).toBe(recorded[NO_SETTINGS]);
  });
});
