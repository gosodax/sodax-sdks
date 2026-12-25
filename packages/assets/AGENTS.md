# packages/assets

Chain and token logos served by URL from `main` through `raw.githubusercontent.com`. Images only: no code, never published, never imported, because an import would bundle the binary.

- `chain/<chainKey>.png` is named by the `ChainKeys` value and `token/<slug>.png` by `tokenLogoSlug(symbol)`. All are PNG, from CoinGecko or approved issuer artwork.
- `packages/types/src/chains/logo-assets.test.ts` fails for a chain or token without a file and for a file nothing claims, so a new token or chain ships its logo in the same pull request. Its `V2_LOGOS` list keeps the logos of removed chains and tokens, because published v2 packages still load them from `main`.
- Apps read `baseChainInfo[key].logo` or `tokenLogo(symbol)` from `@sodax/types`; never hardcode an icon path.
- A new logo URL resolves only after the file is merged to `main`.
