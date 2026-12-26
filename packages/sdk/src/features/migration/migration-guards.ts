import type { SpokeChainKey } from '@sodax/types';
import type { UnifiedBnUSDMigrateParams } from './BnUSDMigrationService.js';

function isMigrationRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isUnifiedBnUSDMigrateParams(value: unknown): value is UnifiedBnUSDMigrateParams<SpokeChainKey> {
  if (!isMigrationRecord(value)) return false;
  if (!('srcbnUSD' in value) || !('dstbnUSD' in value) || !('dstChainKey' in value)) return false;
  if (!('srcAddress' in value) || !('srcChainKey' in value) || !('amount' in value) || !('dstAddress' in value)) {
    return false;
  }
  return true;
}
