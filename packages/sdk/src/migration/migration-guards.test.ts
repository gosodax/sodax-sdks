// packages/sdk/src/migration/migration-guards.test.ts
import { describe, expect, it } from 'vitest';
import { ChainKeys } from '@sodax/types';
import type { UnifiedBnUSDMigrateParams } from './BnUSDMigrationService.js';
import { isUnifiedBnUSDMigrateParams } from './migration-guards.js';

const unifiedFixture = {
  srcAddress: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  srcChainKey: ChainKeys.STELLAR_MAINNET,
  srcbnUSD: 'CCT4ZYIYZ3TUO2AWQFEOFGBZ6HQP3GW5TA37CK7CRZVFRDXYTHTYX7KP',
  dstChainKey: ChainKeys.SONIC_MAINNET,
  dstbnUSD: '0x0000000000000000000000000000000000000004',
  amount: 3n,
  dstAddress: '0x0000000000000000000000000000000000000005',
} satisfies UnifiedBnUSDMigrateParams<typeof ChainKeys.STELLAR_MAINNET>;

describe('migration-guards', () => {
  it('isUnifiedBnUSDMigrateParams accepts the bnUSD shape', () => {
    expect(isUnifiedBnUSDMigrateParams(unifiedFixture)).toBe(true);
  });

  it('isUnifiedBnUSDMigrateParams rejects non-objects and params missing a bnUSD field', () => {
    expect(isUnifiedBnUSDMigrateParams(null)).toBe(false);
    expect(isUnifiedBnUSDMigrateParams('bnUSD')).toBe(false);
    for (const field of ['srcbnUSD', 'dstbnUSD', 'dstChainKey', 'srcAddress', 'srcChainKey', 'amount', 'dstAddress']) {
      const withoutField = Object.fromEntries(Object.entries(unifiedFixture).filter(([key]) => key !== field));
      expect(isUnifiedBnUSDMigrateParams(withoutField), field).toBe(false);
    }
  });
});
