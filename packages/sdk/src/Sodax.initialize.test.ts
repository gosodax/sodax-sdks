/**
 * TODO(config-v2): `initialize()` once discarded constructor overrides. When it is enabled, restore that regression
 * from `git show 6d7ee73:packages/sdk/src/shared/entities/Sodax.initialize.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PartnerFee } from '@sodax/types';
import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';

const USER_FEE: PartnerFee = { address: '0x1111111111111111111111111111111111111111', percentage: 123 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Sodax.initialize — current no-op contract (dynamic fetch/merge disabled)', () => {
  it('resolves ok, preserves the constructor-merged override, and does not fetch while initialize() is a no-op', async () => {
    const sodax = new Sodax({ chains, features, fee: USER_FEE });
    const getAllConfig = vi.spyOn(sodax.backendApi, 'getAllConfig');

    const result = await sodax.initialize();

    expect(result.ok).toBe(true);
    expect(sodax.config.fee).toEqual(USER_FEE); // Sodax → ConfigService wiring carries the held fee option
    expect(sodax.config.isInitialized()).toBe(false); // no-op never flips the flag
    expect(getAllConfig).not.toHaveBeenCalled(); // initialize() does not fetch while disabled
  });
});
