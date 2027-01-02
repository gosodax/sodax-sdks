# apps/playground

Embeddable swap widget and the builder that configures it. What it executes, embed parameters, analytics and release checks are in the [README](README.md). Swap is the only flow; another product is another widget.

## Execution

- A quote does not prove a route can be executed. Keep `canExecute` in line with the mounted wallet families.
- Each destination needs its own connected account: never reuse an EVM address for a non-EVM chain. The review shows the full receiving address and the minimum amount.
- Check the quote again before and after approval, and keep the reviewed minimum through intent creation.
- Save the broadcast transaction before calling `submitTx`. Recovery submits that same transaction and never signs a second deposit. Whether the relay took it is stored on the record, not inferred from an error.
- A batch the wallet never confirmed may still land. Hold the widget, across reloads, until a check finds the deposit or the visitor starts over. Only the EVM account that sent it can answer.
- Choose the signing path from the wallet's chain type, never the payload shape: EVM, Solana, Sui, Stellar and Bitcoin payloads look the same.
- Compare the payload's sender with the connected account, except on Injective, where the two use different formats.
- An unready destination account blocks signing, also while the check is running.
- Never show the backend's `userMessage` for a failed swap: it tells users to cancel, but widget swaps expire and refund on their own.
- The partner fee comes from the portal through the app ID, never from the URL or a visitor, and reaches quote and intent once.
- Local storage is untrusted and optional. Never store a key in it.

## Embedding and privacy

- Partner frames send no analytics unless `VITE_GTM_IN_EMBED` is set, and never a wallet address or transaction hash. Host messages carry status only, and check parent and origin.
- The address bar drops default values and the reader restores them, so change a default on both sides. A framed widget and exported snippets keep the full query string.
- To hide a chain the API still lists, add it to `EXCLUDED_CHAINS` in `lib/assets.ts`, not to the UI.
- Preview changes must not restyle the builder or reload a running swap.

## UI

- The confirm dialog is the only place a swap appears. It renders the snapshot taken when it opened, never the live form, and closes from broadcast on. After a reload, take decimals and symbols from the asset list, not from storage, and leave the legs out when the token is missing there.
- Only our attribution goes under the action button: no custody claims or follow links in a partner's product.
- The picker dialog needs a fixed height, because its lists scroll against it, and an exported embed never gets smaller than `EMBED_MIN_HEIGHT`.
- `lib/pickerOptions.ts` alone orders the picker, and `lib/pickerRanking.ts` holds the curated tiers.
- A brand states one surface color and both themes derive from it. Never invert the ground a partner chose, name a real third-party brand in a preset, or load fonts outside `FONT_STACKS`.
- The theme script in `index.html` must agree with `useBrand`.

Before calling a release ready, a wallet owner signs on mainnet. List the wallet families nobody tested.
