# Migration migration — v1 → v2 (dapp-kit)

Pair: [`features/migration.md`](../../../integration/knowledge/features/migration.md).

The biggest single API change in dapp-kit v2: v1 had a single `useMigrate(spokeProvider)`-style hook (often commented out by the time consumers needed it); v2 split it into dedicated per-action hooks.

## TL;DR

> Cross-cutting conventions (drop `spokeProvider`, single-object hook init, `mutate(vars)` for domain inputs, `mutateAsyncSafe` ergonomics) — see [`../breaking-changes/hook-signatures.md`](../breaking-changes/hook-signatures.md) and [`../breaking-changes/result-handling.md`](../breaking-changes/result-handling.md). Feature-specific deltas below:

1. **`useMigrate(spokeProvider)` is gone.** Replaced by **per-action hooks**:
   - `useMigratebnUSD` — legacy bnUSD ↔ new bnUSD (bidirectional)
   - `useMigrationApprove` — approve before migration (action-discriminated)
   - `useMigrationAllowance` — check approval (action-discriminated)
2. **`useMigratebnUSD` is bidirectional.** v2 detects direction from `(srcbnUSD, dstbnUSD)` token addresses — no separate forward/reverse hook.
3. **All mutations** drop `spokeProvider`; `walletProvider` flows through `mutate(vars)`. SDK-leakage adds `srcChainKey` / `srcAddress` to all action params.
4. **`useMigrationApprove` / `useMigrationAllowance` are action-discriminated.** Same hook handles all migration approvals; pass `action: 'migrate' | 'revert'` to disambiguate.
5. **ICX → SODA, SODA → ICX and BALN → SODA have no equivalent.** ICON support is removed; delete those v1 migration paths instead of porting them.

## Per-method delta

### v1 single hook → v2 per-action hooks

```diff
- // v1 — single hook
- const migrate = useMigrate(spokeProvider);
- await migrate.mutateAsync({ params: { /* ... */ amount } });

+ // v2 — pick the per-action hook (see the bnUSD example below)
+ const { mutateAsyncSafe: migratebnUSD } = useMigratebnUSD();
```

### `useMigratebnUSD` — bidirectional via token addresses

```diff
- // v1 might have had separate forward/reverse hooks (or all-in-one)
+ // v2: one hook; direction detected from (srcbnUSD, dstbnUSD)
+ const { mutateAsyncSafe: migratebnUSD } = useMigratebnUSD();
+ const result = await migratebnUSD({
+   params: {
+     srcChainKey: ChainKeys.BASE_MAINNET,
+     srcAddress: '0x...',
+     srcbnUSD: '0x... (legacy or new)',
+     dstChainKey: ChainKeys.ARBITRUM_MAINNET,
+     dstbnUSD: '0x... (the other one)',
+     amount,
+     dstAddress: '0x...',
+   },
+   walletProvider,
+ });
+ if (!result.ok) {
+   const direction = result.error.context?.direction;   // 'forward' | 'reverse'
+   /* ... */
+ }
```

### `useMigrationApprove` / `useMigrationAllowance` — action-discriminated

```diff
- const { approve } = useMigrationApprove(spokeProvider);
- await approve(params);
+ const { data: isApproved } = useMigrationAllowance({
+   params: { params: bnUSDParams, action: 'migrate' },
+ });
+ const { mutateAsync: approve } = useMigrationApprove();
+ await approve({ params: bnUSDParams, walletProvider, action: 'migrate' });
```

## Approval requirements

| Migration | Approval needed? |
|---|---|
| Legacy bnUSD ↔ new bnUSD (EVM/Stellar source) | Yes |
| Legacy bnUSD ↔ new bnUSD (Sui source) | No |

## Pitfalls

1. **The single `useMigrate` is gone.** Pick the per-action hook that matches your migration. The v1 one-size-fits-all approach doesn't have a v2 shim.
2. **`useMigratebnUSD` direction detection.** v2 detects from token addresses. If both `srcbnUSD` and `dstbnUSD` are on the same side (both legacy or both new), the SDK rejects with `VALIDATION_FAILED`. Use `error.context?.direction` to disambiguate in error messaging.

## Cross-references

- [`features/migration.md`](../../../integration/knowledge/features/migration.md) — v2 reference.
- [`recipes/migration.md`](../../../integration/knowledge/recipes/migration.md) — full v2 worked example (bnUSD).
- `sodax-sdk`: `migration-v1-to-v2/knowledge/features/migration.md` — underlying SDK migration migration.
