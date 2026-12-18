---
name: sodax-sdk-migration
description: 'Granular skill for the @sodax/sdk v2 token-migration feature only — `MigrationService` (`sodax.migration`) covering legacy bnUSD (Sui / Stellar) ↔ new bnUSD in both directions. Use when the task is migrating legacy bnUSD to the new bnUSD or back (e.g. "migrate legacy bnUSD on Sui to new bnUSD", "swap legacy Stellar bnUSD for new bnUSD", "migratebnUSD", "revert new bnUSD to legacy bnUSD"). IMPORTANT — this is NOT the same as v1 → v2 SDK migration (porting old SDK code). That is a separate cross-cutting concern handled by the broad sodax-sdk skill in migration mode and the migration-v1-to-v2/ knowledge subtree. Same word, different concept. Skill links into the parent sodax-sdk knowledge tree.'
license: MIT
metadata:
  version: '0.0.1'
  author: sodax
---

# Token migration (Core SDK granular skill)

Granular skill for `MigrationService` — the SDK module that migrates legacy bnUSD ↔ new bnUSD. Access via `sodax.migration` (sub-service `sodax.migration.bnUSDMigrationService`). Feature tag: `'migration'`.

> **Important disambiguation.** This skill is about the `MigrationService` SDK module. It is **NOT** about porting v1 SDK code to v2 — that lives under the broad `sodax-sdk` skill (migration mode) and the [`../migration-v1-to-v2/knowledge/`](../migration-v1-to-v2/knowledge/) subtree of this package. Same word, different concept.

## Step 0 — Confirm this IS a token-protocol migration

The word "migrate" is overloaded. This skill only handles **legacy bnUSD (Sui / Stellar) ↔ new bnUSD**. If the user phrases the task as:

- *"move / send / transfer SODA from chain A to chain B"* → that's a **bridge** (vault-pair) or a **swap** (solver-routed). Load `sodax-sdk-bridge` or `sodax-sdk-swap` instead.
- *"migrate my v1 SDK code to v2"* → that's the SDK port. Load the broad `sodax-sdk` skill in migration mode and the `migration-v1-to-v2/` knowledge subtree.

Only continue here if the task involves legacy bnUSD.

## Step 1 — Clarify with user before coding

1. **Which chains?** Legacy bnUSD lives on Sui or Stellar; the new bnUSD side is any spoke chain that lists it.
2. **Forward** (legacy → new) **or reverse** (new → legacy)? Both go through `migratebnUSD`; the SDK infers direction from `srcbnUSD` / `dstbnUSD`.
3. **Signed or unsigned-tx flow?**
4. **Need orchestrated full flow** (`migratebnUSD`) **or just intent creation** (`createMigratebnUSDIntent`)?

## Integration workflow

1. [`../integration/knowledge/ai-rules.md`](../integration/knowledge/ai-rules.md).
2. [`../integration/knowledge/features/migration.md`](../integration/knowledge/features/migration.md) — `MigrationService` API surface.
3. Path-specific recipe:
   - Signed → [`../integration/knowledge/recipes/signed-tx-flow.md`](../integration/knowledge/recipes/signed-tx-flow.md)
   - Unsigned → [`../integration/knowledge/recipes/raw-tx-flow.md`](../integration/knowledge/recipes/raw-tx-flow.md)
4. Errors (`feature: 'migration'`) → [`../integration/knowledge/reference/error-codes.md`](../integration/knowledge/reference/error-codes.md).

### Token-migration-specific anti-patterns

- **Using `migration` (the SDK module) and `migration-v1-to-v2` (the SDK port) interchangeably.** Different concerns; reading one playbook for the other will produce broken code.
- **Skipping the allowance check.** Check `isAllowanceValid(params, action)` and call `approve` first when it returns `false`.

## Migration workflow (v1 → v2 of the SDK itself)

If the user is porting v1 `MigrationService` code to v2:

1. [`../migration-v1-to-v2/knowledge/ai-rules.md`](../migration-v1-to-v2/knowledge/ai-rules.md).
2. [`../migration-v1-to-v2/knowledge/features/migration.md`](../migration-v1-to-v2/knowledge/features/migration.md) — v1 `MigrationError` → v2 `SodaxError<C>` with `feature: 'migration'`.

## Verification

1. `pnpm tsc --noEmit` clean.
2. Every `await sodax.migration.<method>(...)` (orchestrators + intent creators) has `if (!result.ok)`.

## Related granular skills (same family)

- [`../staking/SKILL.md`](../staking/SKILL.md) — generic SODA staking.
- [`../recovery/SKILL.md`](../recovery/SKILL.md) — recovery for stuck migration assets on the hub.

For multi-feature tasks, load the broad [`sodax-sdk` skill](../SKILL.md).
