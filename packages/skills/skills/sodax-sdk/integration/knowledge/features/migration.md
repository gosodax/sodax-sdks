# Token migration — `MigrationService`

Migration between legacy bnUSD (on Sui and Stellar) and the new bnUSD on the SODAX hub, in both directions. The hub-side calldata is built by the **`BnUSDMigrationService`** sub-service, which routes legacy ↔ new bnUSD through the shared bnUSD vault.

Access: `sodax.migration`. Service class: `MigrationService` (sub-service `sodax.migration.bnUSDMigrationService`). Feature tag for errors: `'migration'`.

> Don't confuse this feature (the `MigrationService` SDK module) with the v1 → v2 SDK port itself. They share the word "migration" but are independent concerns. The v1 → v2 port playbook lives at [`features/migration.md`](../../../migration-v1-to-v2/knowledge/features/migration.md).

## How it works

Deposit bnUSD on the source spoke chain → relay to hub → execute the hub-side vault transformation → deliver the other bnUSD on the destination chain. When neither endpoint is Sonic, the SDK also waits for the hub → destination-spoke intent to execute.

The `MigrationService` facade exposes 4 async public methods:

- `migratebnUSD` — orchestrator (full execution).
- `createMigratebnUSDIntent` — intent creator (raw or signed spoke tx, no full lifecycle).
- `approve`, `isAllowanceValid` (action-discriminated like staking and money market).

## Public methods

```ts
sodax.migration.migratebnUSD<K>(action): Promise<Result<TxHashPair, SodaxError>>;
sodax.migration.createMigratebnUSDIntent<K, Raw>(action): Promise<Result<IntentTxResult<K, Raw>, SodaxError>>;

sodax.migration.approve<K, Raw>(actionParams, action): Promise<Result<TxReturnType<K, Raw>, SodaxError>>;
sodax.migration.isAllowanceValid<K>(params, action): Promise<Result<boolean, SodaxError>>;
```

## Action params shape

`MigrationParams<K>` (and `MigrationRevertParams<K>`) are aliases of `UnifiedBnUSDMigrateParams<K>`:

```ts
type UnifiedBnUSDMigrateParams<K extends SpokeChainKey> = {
  srcChainKey: K;
  srcAddress: string;
  srcbnUSD: string;              // legacy or new bnUSD; SDK detects direction from address
  dstChainKey: SpokeChainKey;    // required
  dstbnUSD: string;              // the other side
  amount: bigint;
  dstAddress: string;
};
```

## Common call shapes

### bnUSD migrate (forward — legacy → new, e.g. Stellar → BASE)

```ts
const result = await sodax.migration.migratebnUSD({
  params: {
    srcChainKey: ChainKeys.STELLAR_MAINNET,
    srcAddress: 'G…',
    srcbnUSD: 'C…',                     // legacy bnUSD on Stellar
    dstChainKey: ChainKeys.BASE_MAINNET, // required
    dstbnUSD: '0x…',                    // new bnUSD on BASE
    amount: parseUnits('100', 18),
    dstAddress: '0x…',
  },
  raw: false,
  walletProvider: stellarWp,
});

if (!result.ok) return;
const { srcChainTxHash, dstChainTxHash } = result.value;
```

The SDK auto-detects direction from `(srcbnUSD, dstbnUSD)` addresses; the `direction` field surfaces on `error.context` if it fails (`'forward' | 'reverse'`). For the reverse direction (new → legacy), swap the two sides: new bnUSD as `srcbnUSD`, legacy bnUSD on Sui or Stellar as `dstbnUSD`.

### Approve / allowance — action-discriminated

`action` is the **second positional argument** (`MigrationAction = 'migrate' | 'revert'`), not a field inside `params`:

```ts
// approve takes the action-wrapped params, then the action arg:
await sodax.migration.approve(
  { params: bnUSDParams, raw: false, walletProvider },
  'migrate', // or 'revert'
);

// isAllowanceValid takes the BARE migration params (no { params, raw, walletProvider } wrapper,
// no `raw` flag — it is not Raw-generic) plus the action arg:
const allowed = await sodax.migration.isAllowanceValid(bnUSDParams, 'migrate');
```

## Return shapes

| Method | Success type |
|---|---|
| `migratebnUSD` | `TxHashPair` |
| `createMigratebnUSDIntent` | `IntentTxResult<K, Raw>` (`{ tx, relayData }`) |
| `approve` | `TxReturnType<K, Raw>` |
| `isAllowanceValid` | `boolean` |

`approve` can send **two** transactions on a token that rejects a non-zero to non-zero allowance
change (Ethereum USDT is the only listed one today): `approve(0)` is mined first, then the real
approval, so the user signs twice. The returned value is unchanged — one hash, the **last**
transaction's. Detection simulates the approval, so never gate on a token list. Full note: "ERC-20
approval can take two transactions" in [`architecture.md`](../architecture.md).

## Error codes

`feature: 'migration'`. Per-method narrow unions:

| Method | Codes | `error.context.action` | Notes |
|---|---|---|---|
| `migratebnUSD` | full exec set incl. `TX_VERIFICATION_FAILED` | `'migratebnUSD'` | `error.context.direction: 'forward' \| 'reverse'`. Has secondary `phase: 'destinationExecution'` for the bnUSD `waitUntilIntentExecuted` watcher. |
| `createMigratebnUSDIntent` | `VALIDATION_FAILED`, `INTENT_CREATION_FAILED`, `UNKNOWN` | matches | |
| `approve` | `VALIDATION_FAILED`, `APPROVE_FAILED`, `UNKNOWN` | matches | |
| `isAllowanceValid` | `VALIDATION_FAILED`, `ALLOWANCE_CHECK_FAILED`, `UNKNOWN` | n/a | |

## Cross-references

- v1 → v2 migration of this feature: [`features/migration.md`](../../../migration-v1-to-v2/knowledge/features/migration.md).
- Architecture (relay layer's `phase: 'destinationExecution'` for bnUSD): [`../architecture.md`](../architecture.md) § 9.
