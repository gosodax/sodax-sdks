# Migration — `@sodax/dapp-kit`

Token migration: legacy bnUSD (Sui / Stellar) ↔ new bnUSD, in both directions. One migration hook plus shared allowance/approve.

Pair: [`features/migration.md`](../../../migration-v1-to-v2/knowledge/features/migration.md).

## Hook surface

```ts
// @ai-snippets-skip — hook-surface listing; `<inner>` is a type placeholder, not real code
// Mutation
useMigratebnUSD({ mutationOptions });               // Bidirectional (auto-detects direction)

// Allowance + approve (action-discriminated)
useMigrationApprove({ mutationOptions });
// useMigrationAllowance — params nest `{ params: <inner-migration-params>, action }` under the outer `params`
useMigrationAllowance({ params: { params: <inner>, action: 'migrate' | 'revert' }, queryOptions });
```

`use*Approve` is unchanged and still resolves to one transaction hash, but the SDK may send **two**
transactions on a token that rejects a non-zero to non-zero allowance change (Ethereum USDT today) —
the user signs twice and the hash is the **last** one's. An `isPending`-driven "Approving…" should say
so. See "Approve hooks can prompt the wallet twice" in [`architecture.md`](../architecture.md).

## Mutation params

```ts
// @ai-snippets-skip
// useMigratebnUSD — bidirectional, swap srcbnUSD/dstbnUSD + chains for the other direction
type UnifiedBnUSDMigrateParams<K extends SpokeChainKey> = {
  srcChainKey: K;
  srcAddress: string;          // SDK keeps this loose (cross-chain)
  srcbnUSD: string;            // legacy or new bnUSD
  dstChainKey: SpokeChainKey;
  dstbnUSD: string;            // the other one
  amount: bigint;
  dstAddress: string;
};

// All wrapped as TVars: { params: <ParamsType>, walletProvider }
```

## Allowance / approve

The migration approve/allowance hooks are **action-discriminated** — with `action: 'migrate' | 'revert'` passed alongside the params:

```ts
// @ai-snippets-skip
const { data: isApproved } = useMigrationAllowance({
  params: { params: bnUSDParams, action: 'migrate' },   // 'migrate' | 'revert'
});
const { mutateAsync: approve } = useMigrationApprove();
await approve({ params: bnUSDParams, walletProvider, action: 'migrate' });
```

## Migration paths summary

| Migration | Approval needed? | Hook |
|---|---|---|
| bnUSD from an EVM chain | Yes | `useMigratebnUSD` + `useMigrationAllowance` / `useMigrationApprove` |
| bnUSD from Stellar | Yes (`isAllowanceValid` / `approve` cover Stellar) | Same as above |
| bnUSD from Sui | No (the allowance check resolves `true`) | `useMigratebnUSD` |

## Return shapes

| Hook | Returns |
|---|---|
| `useMigratebnUSD` | `SafeUseMutationResult<TxHashPair, Error, ...>` |
| `useMigrationApprove` | `SafeUseMutationResult<TxReturnType<K, false>, Error, ...>` — chain-keyed receipt union (EVM/Stellar differ) |
| `useMigrationAllowance` | `UseQueryResult<boolean, Error>` (already unwrapped) |

## Gotchas

1. **`useMigratebnUSD` is bidirectional.** v2 detects direction from `(srcbnUSD, dstbnUSD)` token addresses. To go the other direction, swap the params; no separate hook.
2. **Gate EVM and Stellar sources on allowance.** Use `useMigrationAllowance` + `useMigrationApprove` before `useMigratebnUSD`.
3. **`useMigratebnUSD` errors include `direction: 'forward' | 'reverse'` on context.** When surfacing errors, distinguish forward vs reverse for clearer messaging.

## Cross-references

- [`../recipes/migration.md`](../recipes/migration.md) — full worked examples.
- [`features/migration.md`](../../../migration-v1-to-v2/knowledge/features/migration.md) — v1 → v2 porting (the v1 dapp-kit had a single `useMigrate(spokeProvider)`-style hook; v2 split it into per-action hooks).
- `sodax-sdk`: `integration/knowledge/features/migration.md` — underlying SDK migration surface.
