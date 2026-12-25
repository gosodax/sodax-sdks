# Bitcoin — `BitcoinWalletProvider`

Backed by `bitcoinjs-lib`, which loads the first time a PSBT is signed. Keys, addresses and message signing are built in.

| | |
|---|---|
| Class | `BitcoinWalletProvider` |
| Interface | `IBitcoinWalletProvider` (from `@sodax/types`) |
| Discriminant style | **Explicit uppercase `type`** (`'PRIVATE_KEY' \| 'BROWSER_EXTENSION'`) |
| Underlying SDK | `bitcoinjs-lib` |

---

## Config

```ts
type BitcoinWalletConfig = PrivateKeyBitcoinWalletConfig | BrowserExtensionBitcoinWalletConfig;

type PrivateKeyBitcoinWalletConfig = {
  type: 'PRIVATE_KEY';
  privateKey: Hex;                     // `0x…` hex, not WIF
  network: 'TESTNET' | 'MAINNET';
  addressType?: BtcAddressType;        // P2WPKH / P2TR / P2SH / P2PKH — defaults to P2WPKH (constant, same on testnet/mainnet)
  defaults?: BitcoinWalletDefaults;
};

type BrowserExtensionBitcoinWalletConfig = {
  type: 'BROWSER_EXTENSION';
  walletsKit: BitcoinWalletsKit;       // consumer-provided adapter
  network: 'TESTNET' | 'MAINNET';
  defaults?: BitcoinWalletDefaults;
};

interface BitcoinWalletsKit {
  getAccounts(): Promise<string[]>;
  signPsbt(psbtHex: string): Promise<{ psbtHex: string }>;
  signMessage(message: string): Promise<string>;
  signEcdsaMessage(message: string): Promise<string>;
  signBip322Message(message: string): Promise<string>;
  getPublicKey(): Promise<string>;
  sendBitcoin?(toAddress: string, satoshis: number): Promise<string>;
}
```

| Mode discriminant | How to detect |
|---|---|
| Private-key | `config.type === 'PRIVATE_KEY'` |
| Browser-extension | `config.type === 'BROWSER_EXTENSION'` |

---

## `BitcoinWalletDefaults`

```ts
type BitcoinWalletDefaults = {
  defaultFinalize?: boolean;           // default true — finalise after signing
};
```

Read directly via `this.defaults.defaultFinalize` — no `mergePolicy` / `mergeDefaults` call. Per-call `finalize` argument on `signTransaction` overrides the default; if both are omitted the implementation falls back to `true`.

---

## Methods

| Method | Signature | Returns |
|---|---|---|
| `getWalletAddress` | `() => Promise<string>` | BTC address (per address type) |
| `getPublicKey` | `() => Promise<string>` | hex public key |
| `getAddressType` | `(address: string) => Promise<BtcAddressType>` | inferred type |
| `signTransaction` | `(psbtBase64: string, finalize?: boolean) => Promise<string>` | raw transaction hex, or the signed PSBT with `finalize: false`. Never broadcasts |
| `signEcdsaMessage` | `(message: string) => Promise<string>` | ECDSA signature |
| `signBip322Message` | `(message: string) => Promise<string>` | BIP-322 signature |
| `getPayment` | `(keyPair, addressType) => bitcoin.Payment` | bitcoinjs `Payment` (PK mode helper) |
| `sendBitcoin` | `(toAddress: string, satoshis: bigint) => Promise<string>` | tx hash — only available in browser-extension mode if `walletsKit.sendBitcoin` is implemented |

---

## Public fields

| Field | Type | Notes |
|---|---|---|
| `chainType` | `'BITCOIN'` (literal) | Discriminant. |

`wallet`, `network` are private. Read the network via the constructor argument.

---

## Gotchas

- **To swap, bridge or lend with BTC, load the `sodax-sdk` skill (integration mode)**: `recipes/bitcoin-swaps-api.md` for a server or script with an API key, `recipes/bitcoin.md` for the SDK. The chain key is `BITCOIN_MPC_MAINNET`.
- **Finalise P2TR when signing** (`finalize` true, the default). With `false` the key is not tweaked and the signature is invalid.
- **The discriminant is `type`, uppercase.** Bitcoin and Stellar use this style — every other chain uses field presence. Easy to confuse.
- **`addressType` is optional in PK mode.** If you omit it, the provider defaults it to `P2WPKH` (a constant — the same on testnet and mainnet, not network-dependent); set it explicitly for P2TR / P2SH / P2PKH. Browser-extension mode has no `addressType` field — the provider just uses the address `walletsKit.getAccounts()` returns, which carries whatever type the wallet uses.
- **PSBT inputs are base64-encoded** when passed to `signTransaction`. In browser-extension mode the same base64 string is forwarded to `walletsKit.signPsbt`; the kit's parameter is misleadingly named `psbtHex` but receives base64. The kit returns a signed PSBT which the provider parses as hex when finalising.
- **`sendBitcoin` is optional on the wallet kit.** Some browser-extension wallets (Xverse / Unisat) implement it; others don't. Guard on its presence.
- **`signEcdsaMessage` vs `signBip322Message`** — choose based on what your verifier expects. BIP-322 is the more modern, structured signature spec; ECDSA is the legacy `signmessage` RPC behavior.

---

## See also

- [`recipes/setup-private-key.md`](../recipes/setup-private-key.md)
- [`recipes/setup-browser-extension.md`](../recipes/setup-browser-extension.md)
- [`recipes/sign-and-broadcast.md`](../recipes/sign-and-broadcast.md)
