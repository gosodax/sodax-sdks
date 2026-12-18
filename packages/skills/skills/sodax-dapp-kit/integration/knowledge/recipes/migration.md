# Recipe: Migration

Legacy bnUSD (Sui / Stellar) ↔ new bnUSD migration, in both directions.

**Depends on:** [setup.md](setup.md), [wallet-connectivity.md](wallet-connectivity.md)

## Hooks

| Hook | Type | Purpose |
|------|------|---------|
| `useMigratebnUSD` | Mutation | Legacy bnUSD ↔ new bnUSD (bidirectional, any spoke chain) |
| `useMigrationApprove` | Mutation | Approve token spending before migration |
| `useMigrationAllowance` | Query | Check if approval is needed |

## Migration Paths

| From | To | Reversible | Approval needed |
|------|----|-----------|----------------|
| Legacy bnUSD (Sui / Stellar) | New bnUSD | Yes (same hook, swap src/dst) | Yes for Stellar and EVM sources; no for Sui |

## bnUSD Migration (bidirectional)

Works for legacy ↔ new bnUSD across spoke chains. Requires approval on EVM and Stellar sources.

```tsx
import { useMigratebnUSD, useMigrationAllowance, useMigrationApprove } from '@sodax/dapp-kit';
import { useWalletProvider } from '@sodax/wallet-sdk-react';
import { ChainKeys } from '@sodax/sdk';
import type { UnifiedBnUSDMigrateParams } from '@sodax/sdk';

function BnUSDMigration({ srcAddress, dstAddress }: { srcAddress: string; dstAddress: string }) {
  const walletProvider = useWalletProvider({ xChainId: ChainKeys.STELLAR_MAINNET });

  const bnUSDParams: UnifiedBnUSDMigrateParams<typeof ChainKeys.STELLAR_MAINNET> = {
    srcChainKey: ChainKeys.STELLAR_MAINNET,
    srcAddress,
    srcbnUSD: 'C...', // legacy bnUSD contract on Stellar
    dstChainKey: ChainKeys.ARBITRUM_MAINNET,
    dstbnUSD: '0x...', // new bnUSD address on Arbitrum
    amount: 1_000_000_000_000_000_000n, // 18 decimals
    dstAddress, // Arbitrum recipient
  };

  const { data: isApproved } = useMigrationAllowance({
    params: { params: bnUSDParams, action: 'migrate' },
  });
  const { mutateAsync: approve, isPending: isApproving } = useMigrationApprove();
  const { mutateAsync: migratebnUSD, isPending: isMigrating } = useMigratebnUSD();

  const handleMigrate = async () => {
    if (!walletProvider) return;
    try {
      if (!isApproved) {
        await approve({ params: bnUSDParams, walletProvider, action: 'migrate' });
      }
      const txHashPair = await migratebnUSD({ params: bnUSDParams, walletProvider });
      console.log('bnUSD migrated:', txHashPair);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <button onClick={handleMigrate} disabled={isMigrating || isApproving || !walletProvider}>
      {isApproving ? 'Approving...' : isMigrating ? 'Migrating...' : 'Migrate bnUSD'}
    </button>
  );
}
```

## Notes

- **EVM and Stellar bnUSD sources** require approval before migrating; a Sui source does not.
- `useMigratebnUSD` is bidirectional — swap `srcbnUSD`/`dstbnUSD` and `srcChainKey`/`dstChainKey` to go the other direction.
