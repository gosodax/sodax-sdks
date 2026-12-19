# Stellar — `StellarWalletProvider`

Backed by the bundled `@sodax/stellar-sdk`, a vendored slice of `@stellar/stellar-sdk` 17 (`Horizon.Server` only — classic `Transaction` signing + Horizon polling; no Soroban surface).

| | |
|---|---|
| Class | `StellarWalletProvider` |
| Interface | `IStellarWalletProvider` (from `@sodax/types`) |
| Discriminant style | **Explicit uppercase `type`** (`'PRIVATE_KEY' \| 'BROWSER_EXTENSION'`) |
| Underlying SDK | bundled `@sodax/stellar-sdk` (vendored slice of `@stellar/stellar-sdk` 17) |

---

## Config

```ts
type StellarWalletConfig = PrivateKeyStellarWalletConfig | BrowserExtensionStellarWalletConfig;

type PrivateKeyStellarWalletConfig = {
  type: 'PRIVATE_KEY';
  privateKey: Hex;                     // `0x…`
  network: 'TESTNET' | 'PUBLIC';
  rpcUrl?: string;                     // defaults to a public Horizon URL per network
  defaults?: StellarWalletDefaults;
};

type BrowserExtensionStellarWalletConfig = {
  type: 'BROWSER_EXTENSION';
  walletsKit: StellarWalletsKit;       // Freighter / xBull / Lobstr adapter
  network: 'TESTNET' | 'PUBLIC';
  rpcUrl?: string;
  defaults?: StellarWalletDefaults;
};

interface StellarWalletsKit {
  getAddress(): Promise<{ address: string }>;
  signTransaction(tx: XDR, options: { networkPassphrase: string }): Promise<{ signedTxXdr: XDR }>;
}
```

| Mode discriminant | How to detect |
|---|---|
| Private-key | `config.type === 'PRIVATE_KEY'` |
| Browser-extension | `config.type === 'BROWSER_EXTENSION'` |

---

## `StellarWalletDefaults`

```ts
type StellarWalletDefaults = {
  pollInterval?: number;               // ms — default 2_000
  pollTimeout?: number;                // ms — default 60_000 (≥ 30_000 recommended on mainnet)
  networkPassphrase?: string;          // override for FUTURENET / private networks
};
```

Merge strategy: flat (`mergeDefaults`).

---

## Methods

| Method | Signature | Returns |
|---|---|---|
| `getWalletAddress` | `() => Promise<string>` | Stellar address |
| `signTransaction` | `(tx: XDR, options?: { address?: string }) => Promise<XDR>` | signed XDR. Pass `address` when a SPECIFIC account must sign (sponsored reserves, multisig) — without it a browser wallet signs with whatever account is active, yielding a well-formed envelope carrying the wrong signature. The private-key provider throws if `address` is not the key it holds. |
| `waitForTransactionReceipt` | `(hash: string, options?: Pick<StellarWalletDefaults, 'pollInterval' \| 'pollTimeout'>) => Promise<…>` | tx result; respects `pollInterval` / `pollTimeout` (`networkPassphrase` is NOT accepted per-call) |

---

## Public fields

| Field | Type | Notes |
|---|---|---|
| `chainType` | `'STELLAR'` (literal) | Discriminant. |

`wallet`, `server` (`Horizon.Server`), and `networkPassphrase` are private. Pass overrides via `defaults` instead of mutating fields.

---

## Gotchas

- **`networkPassphrase` is derived from `network`.** Override via `defaults.networkPassphrase` only for FUTURENET or private networks.
- **`rpcUrl` defaults to a public Horizon endpoint.** Replace with a private RPC for production.
- **`pollTimeout` floor of 30_000 ms is a strong recommendation, not enforced.** Mainnet confirmation typically takes 5–30 s. Setting it too low surfaces false negatives.
- **Stellar uses XDR strings** for both transaction input and signed output — the type alias `XDR` is from `@sodax/types`.

---

## See also

- [`recipes/setup-private-key.md`](../recipes/setup-private-key.md)
- [`recipes/setup-browser-extension.md`](../recipes/setup-browser-extension.md)
- [`recipes/sign-and-broadcast.md`](../recipes/sign-and-broadcast.md)
