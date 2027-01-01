# apps/bundle-fixtures

Small apps built with every bundler the SDK supports, to check what an app's bundle holds. The package is private, has no `build` script, and is not part of `pnpm build`.

## What runs

`pnpm check:app-bundles` runs `check.mjs`. Build the packages first (`pnpm build:packages`); Chrome must be installed, or set `PLAYWRIGHT_CHANNEL` to another browser channel.

The check copies this package out of the workspace with `pnpm deploy`. There, `@sodax/sdk`, `@sodax/wallet-sdk-react` and the `@sodax/*` packages it depends on are the files they publish, and every other package is at the version the lockfile pins. It then builds each app with each bundler setup and opens it in Chrome. The rules it enforces are listed at the top of `check.mjs`.

## Files

- `apps/*.js`: one app per case. Each sets `globalThis.fixture.started` to `true` when it works; `add-later.js` also has `addLater()`. The `wallet-*.js` apps render with React; `wallet-hook.js` is what the other two are measured against.
- `mount.js`: renders a wallet app inside React Query.
- `bundlers.mjs`: one build function per setup, each with the bundler's production defaults for a browser.
- `budgets.json`: per setup, the largest share of the everything app that the app with EVM and swaps may add, the bytes the app with one helper may add, and the largest share of every chain type's wallets that the app with EVM wallets may add.
- `measure.mjs`: sizes, markers and the comparison with the budgets, tested in `measure.test.mjs`.
- `browser.mjs`: serves a built app and loads it in Chrome.

## Rules

- An app imports the SDK the way the docs tell users to. Do not add an alias or a plugin to make a case pass; the one alias, for Node's `crypto`, stands in for a module a browser does not have.
- A budget goes up only with the reason stated in the pull request. The `next` helper budget is far above the others: Turbopack keeps every import of a file it loads for one export, so a helper that shares a built file with its feature's service brings what the service imports.
- A new bundler setup needs a build function in `bundlers.mjs` and a line in `budgets.json`.
- To look at the built apps, deploy by hand: `pnpm --filter bundle-fixtures deploy --legacy --prod /tmp/bf`, then `node /tmp/bf/check.mjs --deployed`. The apps are under `/tmp/bf/work/<setup>/<app>`.
