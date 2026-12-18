# Token migration (legacy bnUSD) — v1 → v2

Pure-SDK migration playbook for `MigrationService` (the SDK module — not v1→v2 SDK porting).

Pair: [`features/migration.md`](../../../integration/knowledge/features/migration.md).

## TL;DR

1. **Drop `spokeProvider`. Pass `walletProvider` directly.**
2. **Add `srcChainKey` + `srcAddress` to every action params.** The param type is `UnifiedBnUSDMigrateParams<K>`; `MigrationParams<K>` is an alias of it.
3. **`migratebnUSD` returns `Result<TxHashPair>`.** v1 returned a string tx hash and threw on error.
4. **`migratebnUSD` carries `direction` on error context** — `'forward'` (legacy → new) or `'reverse'` (new → legacy). The SDK detects direction from `(srcbnUSD, dstbnUSD)` addresses.
5. **Errors → `SodaxError` + `Result<T>`.** v1's `MigrationError<MigrationErrorCode>` is gone.
6. **ICX → SODA, SODA → ICX and BALN → SODA have no equivalent in the current SDK.** ICON support is removed: delete v1 `migrateIcxToSoda`, `revertMigrateSodaToIcx`, `migrateBaln`, `getAvailableAmount` and `BalnSwapService` call sites instead of porting them.

## Type / symbol cheat sheet

### Field-level renames

| Type | v1 shape | v2 shape | Notes |
|---|---|---|---|
| `MigrationParams` | non-generic | `MigrationParams<K extends SpokeChainKey>` = `UnifiedBnUSDMigrateParams<K>` | Alias of the bnUSD param type. |
| `UnifiedBnUSDMigrateParams` | non-generic | `UnifiedBnUSDMigrateParams<K>` with `srcChainKey`, `srcAddress`, `srcbnUSD`, `dstChainKey`, `dstbnUSD`, `amount`, `dstAddress` (bnUSD fields typed `string`) | Generic added; bnUSD fields are `srcbnUSD`/`dstbnUSD`, and `dstChainKey` is required. |

### Deleted symbols

- `MigrationError<MigrationErrorCode>` and `isMigrationError` — replaced by `SodaxError<C>` + `feature: 'migration'`.
- The 6 v1 separate-method-per-direction names (`migrateBnUSDForward`, `migrateBnUSDReverse`, …) — collapsed into `migratebnUSD` with auto-direction detection on `error.context.direction`.

### v1 → v2 error code crosswalk

| v1 `MigrationErrorCode` | v2 code + context |
|---|---|
| `MIGRATE_BNUSD_FORWARD_FAILED` | `EXECUTION_FAILED` (`action: 'migratebnUSD'`, `direction: 'forward'`) |
| `MIGRATE_BNUSD_REVERSE_FAILED` | `EXECUTION_FAILED` (`action: 'migratebnUSD'`, `direction: 'reverse'`) |

`migratebnUSD` additionally has `phase: 'destinationExecution'` on errors from its secondary `waitUntilIntentExecuted` watcher (after the primary relay completes, bnUSD waits for the destination contract to finalize).

## Per-method delta

### `migratebnUSD` (replaces v1 forward + reverse methods)

```diff
- // v1 had two methods:
- await sodax.migration.migrateBnUSDForward({ amount, /* … */ }, spokeProvider);
- await sodax.migration.migrateBnUSDReverse({ amount, /* … */ }, spokeProvider);

+ // v2 has one method; SDK detects direction from (srcbnUSD, dstbnUSD):
+ const result = await sodax.migration.migratebnUSD({
+   params: {
+     srcChainKey, srcAddress,
+     srcbnUSD,     // legacy or new bnUSD
+     dstChainKey,  // required
+     dstbnUSD,     // the other one
+     amount,
+     dstAddress,
+   },
+   raw: false,
+   walletProvider,
+ });
+ if (!result.ok) {
+   const dir = result.error.context?.direction;  // 'forward' | 'reverse'
+   /* … */
+ }
```

### Approve / allowance — action-discriminated

`action` is the **second positional argument**, typed `MigrationAction = 'migrate' | 'revert'` — not a field inside `params`:

```ts
// approve: action-wrapped params, then the action arg
await sodax.migration.approve(
  { params, raw: false, walletProvider },
  'migrate', // or 'revert'
);

// isAllowanceValid: BARE migration params (no wrapper, NOT Raw-generic, no `raw` flag) + action arg
const allowed = await sodax.migration.isAllowanceValid(params, 'migrate');
```

## Pitfalls

Cross-cutting traps (Result destructuring, error-model migration, srcChain/dstChain renames, etc.) live in [`../ai-rules.md`](../ai-rules.md). The list below is feature-specific — typecheck fingerprints, return-shape diffs, and gotchas unique to this feature.

1. **`migratebnUSD` direction detection.** v1 had explicit forward/reverse methods; v2 detects from `(srcbnUSD, dstbnUSD)`. If both are on the same side (both legacy or both new), the SDK rejects with `VALIDATION_FAILED`. Use the `direction` field on `error.context` to disambiguate in error messaging.
2. **`destinationExecution` phase on bnUSD errors** — these errors land **after** the relay succeeds. The spoke and hub txs may already exist; the destination-side finalization is what failed. Distinguish from primary relay errors (`phase: 'relay'`) when surfacing UX.

## Verification

```bash
pnpm -C <your-app-dir> checkTs

grep -rE "spokeProvider:\s*\w+|migrateBnUSDForward\b|migrateBnUSDReverse\b|isMigrationError\b|MigrationError\b" src/
```

## Cross-references

- v2 token migration usage: [`features/migration.md`](../../../integration/knowledge/features/migration.md).
- Cross-cutting prerequisites listed in [`../README.md`](../README.md).
