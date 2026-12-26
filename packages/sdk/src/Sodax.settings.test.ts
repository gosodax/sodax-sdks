// Pins what each settings value makes of `sodax.instanceConfig`, as a digest per case of `settingsCases.ts`.
// Re-record with RECORD_SETTINGS_FIXTURE=1 only when a change of the packaged configuration is intended.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Sodax } from './Sodax.js';
import { chains } from './all.js';
import { digest } from './test-utils/digest.js';
import { CHAIN_SETTINGS, V2_SETTINGS } from './test-utils/settingsCases.js';
import recorded from './Sodax.settings.fixture.json' with { type: 'json' };

const FIXTURE_PATH = fileURLToPath(new URL('./Sodax.settings.fixture.json', import.meta.url));
const NO_SETTINGS = 'no settings';

describe('the instanceConfig each settings value produces', () => {
  it('has a case for every chain type', () => {
    expect(Object.keys(CHAIN_SETTINGS).sort()).toEqual(Object.keys(chains).sort());
  });

  it('equals the recorded one, and no two cases produce the same', () => {
    const trace: Record<string, string> = { [NO_SETTINGS]: digest(new Sodax().instanceConfig) };
    for (const [name, options] of Object.entries(V2_SETTINGS)) trace[name] = digest(new Sodax(options).instanceConfig);

    if (process.env.RECORD_SETTINGS_FIXTURE) writeFileSync(FIXTURE_PATH, `${JSON.stringify(trace, null, 2)}\n`);
    expect(trace).toEqual(recorded);
    expect(new Set(Object.values(trace)).size).toBe(Object.keys(trace).length);
  });
});
