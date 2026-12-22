# Solana — `SolanaWalletProvider`

Bundles the `@solana/web3.js` and `@solana/spl-token` code it needs, so there is no Solana package to install. An app that installs `@solana/web3.js` itself gets its types on this class.

| | |
|---|---|
| Class | `SolanaWalletProvider` |
| Interface | `ISolanaWalletProvider` (from `@sodax/types`) |
| Discriminant style | **Field presence** (no `type` field) |
| Underlying SDK | `@solana/web3.js` code, bundled |

---

## Config

```ts
type SolanaWalletConfig = PrivateKeySolanaWalletConfig | BrowserExtensionSolanaWalletConfig;

type PrivateKeySolanaWalletConfig = {
  privateKey: Uint8Array;              // secret key bytes — usually length 64
  endpoint: string;                    // RPC URL
  defaults?: SolanaWalletDefaults;
};

type BrowserExtensionSolanaWalletConfig = {
  wallet: WalletContextState;          // { publicKey, signTransaction }
  endpoint: string;
  defaults?: SolanaWalletDefaults;
};

interface WalletContextState {
  publicKey: PublicKey | null;
  signTransaction: SignerWalletAdapterProps['signTransaction'] | undefined;
}
```

| Mode discriminant | How to detect |
|---|---|
| Private-key | `'privateKey' in config` |
| Browser-extension | `'wallet' in config` |

---

## `SolanaWalletDefaults`

```ts
type SolanaWalletDefaults = {
  connectionCommitment?: Commitment;      // for Connection ctor — default 'confirmed'
  connectionConfig?: ConnectionConfig;    // overrides connectionCommitment if present
  sendOptions?: SendOptions;              // default for sendRawTransaction
  confirmCommitment?: Commitment;         // for confirmation polling — default 'finalized'
};
```

`connectionConfig` is the full ConnectionConfig — if you set it, `connectionCommitment` is ignored.

---

## Methods

| Method | Signature | Returns |
|---|---|---|
| `getWalletAddress` | `() => Promise<string>` | base58 public key |
| `getWalletBase58PublicKey` | `() => SolanaBase58PublicKey` | synchronous public key |
| `sendTransaction` | `(rawTx: SolanaSerializedTransaction, options?: SendOptions) => Promise<string>` | signature |
| `sendTransactionWithConfirmation` | `(rawTx, optionsOrCommitment?: Commitment \| { send?: SendOptions; commitment?: Commitment }) => Promise<string>` | signature, after confirmation |
| `waitForConfirmation` | `(signature, commitment?) => Promise<…>` | confirmation status |
| `buildV0Txn` | `(rawInstructions: SolanaRawTransactionInstruction[]) => Promise<SolanaSerializedTransaction>` | serialised v0 transaction |
| `getAssociatedTokenAddress` | `(mint) => Promise<SolanaBase58PublicKey>` | derived ATA |
| `getBalance` | `(publicKey) => Promise<number>` | lamports |
| `getTokenAccountBalance` | `(publicKey) => Promise<RpcResponseAndContext<TokenAmount>>` | SPL balance |

Default slice merging:
- `defaults.sendOptions` → merged into `sendTransaction(_, options)`.
- `defaults.confirmCommitment` → falls back when the commitment resolved from `sendTransactionWithConfirmation`'s 2nd arg (the object's `commitment`, or a bare `Commitment`) is undefined.
- `defaults.connectionCommitment` / `defaults.connectionConfig` → used at construction time only.

---

## Public fields

| Field | Type | Notes |
|---|---|---|
| `chainType` | `'SOLANA'` (literal) | Discriminant. |
| `connection` | `Connection` | Has the whole web3.js `Connection` API, derived from `endpoint` + defaults. Calls the provider does not make itself load a bundled web3.js file on first use. |

`wallet` (Keypair or `WalletContextState`) is private — call provider methods instead.

---

## Gotchas

- **`buildV0Txn` is the canonical path for building transactions.** It picks the keypair-vs-adapter signing path internally based on construction mode. Don't construct transactions yourself.
- **`WalletContextState.signTransaction` is allowed to be `undefined`.** This mirrors Solana's wallet adapter, where a wallet may not implement signing. The provider throws at signing time if `signTransaction` is missing.
- **Don't use `instanceof` across libraries.** Keys, transactions and `connection` from this provider work when passed to the app's own `@solana/web3.js`, but `x instanceof PublicKey` or `tx instanceof VersionedTransaction` is false. In a custom `signTransaction`, test `'version' in tx` instead.
- **`privateKey` takes the secret key bytes, not a `Keypair`.** A web3.js `Keypair` passed as `wallet` is rejected; use `{ privateKey: keypair.secretKey, endpoint }`.
- **`confirmCommitment` defaults to `'finalized'`.** Slow but safe. Lower (`'confirmed'`) for faster UX, with the usual finality caveats.
- **`endpoint` is a required field.** There is no public-RPC fallback like EVM has.

---

## See also

- [`recipes/setup-private-key.md`](../recipes/setup-private-key.md)
- [`recipes/setup-browser-extension.md`](../recipes/setup-browser-extension.md)
- [`recipes/sign-and-broadcast.md`](../recipes/sign-and-broadcast.md)
