---
'@sodax/wallet-sdk-react': minor
---

An app can load only the wallet code of the chain types it uses. Mount `SodaxChainWalletsProvider` with the wallets of each chain type, imported from that chain type's path:

```tsx
import { SodaxChainWalletsProvider } from '@sodax/wallet-sdk-react';
import { evmWallets } from '@sodax/wallet-sdk-react/xchains/evm';

<SodaxChainWalletsProvider wallets={{ EVM: evmWallets.with({ ssr: true }) }}>{children}</SodaxChainWalletsProvider>;
```

`.with()` takes the settings of that chain type's slot in `SodaxWalletConfig`, and every hook works the same. `SodaxWalletProvider` is unchanged and still brings every chain type. Hooks no longer bring any chain's wallet code with them.
