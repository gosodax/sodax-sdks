---
'@sodax/types': minor
---

Add Cardano ADA and the eleven money-market Robinhood Stock Tokens on the XRP Ledger to the money market. The pool already lists both: sodaADA is a reserve (50% LTV, borrowing enabled), and each stock's XRPL hub asset belongs to its equity vault. `SodaTokens.sodaADA` joins `moneyMarketHubVaults`, so it appears in `moneyMarketReserveAssets` and the Sonic money-market list. ADA is listed for `CARDANO_MAINNET`. AAPL, MSFT, NVDA, GOOGL, AMZN, META, TSLA, SPCX, SPY, QQQ and GLD are appended to the XRP Ledger list. As on the other chains, the stocks are collateral only: borrowing them is disabled on the pool.
