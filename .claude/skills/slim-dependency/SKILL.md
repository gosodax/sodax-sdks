---
name: slim-dependency
description: 'Use when replacing a heavy third-party dependency that SODAX packages use only a small slice of with a private, unpublished workspace package holding just that slice, ported from the latest upstream release and proven byte-identical by parity fixtures. Triggers on "slim the X dependency", "drop @x/* from the sdk", "vendor only what we use from X", "replace X with a local package", "cut the bundle weight of X", "trim X like the other chain SDKs". Not for adding a new dependency (isolate it through packages/libs) or for packages SODAX uses whole.'
---

# Slimming a Third-Party Dependency

> The nearest existing slim package is the ground truth: any `packages/*` whose `package.json` has
> `"private": true` and an `upstream` field. Copy its shape, then verify every path and config key
> against the current tree; the build configs drift. If none exists yet, follow the shapes spelled
> out below. Never assume; confirm in `src/`.

The outcome is always the same: published `@sodax/*` packages stop declaring the upstream
dependency, a private workspace package holds only the code SODAX reaches, consumers bundle it,
behaviour is byte-identical to upstream, and the size drop is measured.

## 0. Before writing anything — STOP and ask if any is missing

- **An issue with a spec** (see `.github/issue-workflow.md`): which upstream packages go, which stay
  (non-goals, e.g. a wallet modal used whole), and acceptance criteria for parity, size and live checks.
- **License.** MIT, Apache-2.0, BSD and ISC can be ported with attribution. GPL, an unlicensed
  package, or a conflict between the declared license and the shipped `LICENSE` file is a
  maintainer decision; record the decision in `NOTICE`.
- **Base branch**, and which other slimming pull requests are in flight against it (they conflict
  on shared files; see §8).

## 1. Inventory what SODAX actually uses

- Search `packages/` and `apps/` (`.ts`, `.tsx`, `.mts`, `.js`, `.mjs`, `.cjs`) for every upstream
  package name, catching static imports, `import()` and `require()`. Also find the `@sodax/libs`
  subpaths that re-export it (`packages/libs` entry files and `noExternal`) and search for those
  subpaths too. List each imported symbol and which `@sodax/*` package imports it.
- Follow each symbol to the code it reaches, including methods called on returned objects. That
  set, and nothing else, is what the private package keeps.
- Note heavy transitive dependencies (`axios`, `zod`, `tweetnacl`, `big.js`, extra `viem` or
  `@solana/*` copies) and whether something SODAX already ships replaces them (`fetch`,
  `@noble/curves`, `@noble/hashes`, `viem`, plain `bigint`).
- Note every upstream type that appears in a public `@sodax/*` signature: those become type-level
  breaking changes for the migration guide (§6).

## 2. Measure before

Measure on the base branch before changing anything, and reuse the exact method after:

- **Slice size:** an esbuild entry that imports exactly the symbols SODAX uses, browser ESM,
  minified, Node builtins external; report minified and gzip.
- **Package size:** the same build of each affected package's `src/index.ts` (or
  `import { Sodax } from '@sodax/sdk'`).
- **Install closure:** unique packages and MB in `pnpm list --prod` for each affected package, and
  the `pnpm-lock.yaml` package count.

Write the method down; the PR table needs it.

## 3. Create the private package

Name it `packages/<name>-sdk`, package name `@sodax/<name>-sdk`. Start from the nearest slim package:

- `package.json`: `"private": true`, `"version": "0.0.0"`, `"type": "module"`, `"sideEffects": false`,
  `exports` per entry, the `license` of the upstream code, and an `upstream` object recording each
  source package's `repository`, `version` and full `commit`. Scripts: `build`, `checkTs`, `test`,
  `lint`, `pretty`, `check:knip`, `clean`. Runtime `dependencies` only for what the kept code
  needs, preferring what consumers already ship. Never add it to `sdks-publish.yml`.
- `LICENSE`: the upstream license text verbatim (one per upstream license when they differ).
- `NOTICE`: the package name, upstream copyright lines, each source package with version and short
  commit, and a "Modifications by SODAX" list naming every intentional difference (removed
  features, replaced dependencies, narrowed types, changed error types). For Apache-2.0 sources,
  carry over the upstream `NOTICE` contents too.
- `AGENTS.md` (what it holds, then the rules no check enforces) and a 5-line `CLAUDE.md` shim; `README.md` stating it
  is private and never installed directly, with absolute GitHub links.
- `biome.json` extending the root, `knip.json`, `tsconfig.json`, `tsconfig.check.json` (adds
  `test/`), `vitest.config.ts`.

Layout, by case:

- **Small slice:** port the kept functions into a flat `src/` tree in repo style.
- **Large slice kept close to upstream:** copy files under `src/vendor/<upstream>/` with per-file
  imports (no barrels), mark each deliberate edit with a `// SODAX:` comment, exclude `src/vendor/**`
  from Biome so upstream diffs stay readable, and expose only `src/*.ts` entry files; consumers
  never deep-import `vendor/`.
- **Generated code** (protobuf, XDR): commit the generator script with the exact upstream inputs;
  never hand-edit its output.

## 4. Port the code

- Source it from the latest upstream release at a pinned commit, not from the version the repo
  currently installs. If the ported functions changed between the two, say so in the PR; if they
  did not, say that too.
- Keep only what §1 found. Delete unused methods of kept classes as well; `check:knip` must report
  no unused files or exports in the package.
- Keep upstream behaviour, including edge cases and thrown errors (a guard upstream throws on must
  still throw). Every deliberate difference goes in `NOTICE`.
- Repo rules apply on top of the copy: no new `any`, `@ts-ignore`, non-null `!` or unsafe casts.
- Check the runtime the upstream code assumed. Bundling it changes where it runs: code an app's
  bundler used to prebundle and polyfill now ships inside `@sodax/*` and runs when the SDK is
  imported. List every Node global it reads (`Buffer`, `process`, `global`, `setImmediate`) and
  everything it does at import time (static initializers, top-level calls); import what it needs
  (`import { Buffer } from 'buffer'`) and declare that package on every consumer (§6). Set
  `"types": []` in the package `tsconfig.json` (tests get `["node"]` in `tsconfig.check.json`) so
  a global read fails typecheck as well as lint, and add a test that imports the package with the
  global stubbed away (`packages/ton-sdk/test/no-global-buffer.test.ts`).

## 5. Prove parity with upstream fixtures

- `scripts/capture-fixtures.mjs <dir>` loads the upstream packages from a directory outside the
  repo where they are installed (`npm i <pkg>@<version>` in a temp dir) and writes
  `test/fixtures/upstream.json` with the upstream versions it ran against. Inputs live in
  `test/fixtures/cases.json` or come from a seeded PRNG, so recapture is deterministic.
- `test/parity.test.ts` replays the same inputs through the private package and compares outputs
  exactly. Cover every value that reaches a wallet, a contract or the network (addresses, hashes,
  encoded messages, calldata, signatures, signed transactions), formatting and math across their
  boundaries, and malformed input. Confirm the suite bites: flip one stored byte or bit and see it fail.
- If SODAX shipped an older upstream version than the one ported, capture fixtures from the shipped
  version too, or show the ported functions did not change between them.
- A parity failure is a bug in the port, not a fixture to update.
- Deterministic test keys in fixtures trip the gitleaks broad pass: allowlist the package's
  `test/fixtures/` path in `.gitleaks.toml` only, with a one-line comment, never in
  `.gitleaks-strict.toml`. The strict pass flags a 64-hex value under a `privateKey` /
  `secretKey`-style name in any non-test file, JSON fixtures included, so store seeds rather than
  keys in fixtures, derive keys inside the test, or use the fake key the strict config allowlists.
  Run both configs.

## 6. Wire the consumers

For each `@sodax/*` package that imported the upstream code:

- Replace the imports with `@sodax/<name>-sdk` entries, and remove the upstream packages from its
  `package.json`.
- List `@sodax/<name>-sdk` as a `workspace:*` **devDependency** (never a dependency: it is not on
  npm), bundle it, and inline its declarations. In the consumer's `tsup.config.ts`:

  ```ts
  dts: { compilerOptions: { rootDir: '..', paths: { '@sodax/<name>-sdk': ['../<name>-sdk/src/index.ts'] } } },
  noExternal: [/* existing entries */ '@sodax/<name>-sdk'],
  ```

  Add one `paths` entry per subpath export. A consumer `dist` must never import the package.
- Declare the private package's runtime dependencies on every consumer that bundles code reaching them.
- Add it to the consumer's `knip.json` `ignoreDependencies`, and add the package to
  `NO_SKILL_PACKAGES` in `scripts/ai-drift-scope.mjs`.
- Route it from the root `AGENTS.md` package table. That file has a hard line cap
  (`pnpm check:ai-dev-files`), so private slim packages share one row: extend that row's role and
  guide links instead of adding a row. If the row does not exist yet, creating it means merging or
  trimming another line of root `AGENTS.md` in the same change. Run `pnpm check:ai-dev-files`
  right after the edit.
- If `packages/libs` re-exports the upstream (§1), retarget those subpaths to the private package
  and drop the upstream from libs' `package.json` and tsup `noExternal`. Removing a published
  subpath instead is a breaking change: record it in the migration guide.
- Remove the upstream catalog entries from `pnpm-workspace.yaml`, reinstall, and confirm
  `pnpm why <upstream>` is empty (or only reached through a dependency the spec keeps).
- Treat `overrides` (security pins on transitives) and `trustPolicyExclude` entries separately:
  remove one only when `pnpm why <transitive>` shows nothing reaches it after the reinstall.

## 7. Document

- **Migration guide** (`packages/sdk/docs/MIGRATION_*.md` for the major being prepared): a section
  "<Name> dependencies replaced" saying what is no longer installed, that behaviour is unchanged,
  and every type-level break with its conversion path (for example through a string or bytes).
- Package READMEs and `packages/sdk/docs/` pages that name the old dependency; re-run
  `pnpm docs:sync-pages` for mapped ones. Update `packages/skills` if a partner-facing type changed.

## 8. Verify and open the pull request

- Package gates: `cd packages/<name>-sdk && pnpm build && pnpm checkTs && pnpm test && pnpm lint && pnpm check:knip`.
- Repo gates and review loop: follow `.github/pr-readiness.md`.
- Dist check: grep every consumer `dist` (`.mjs`, `.cjs`, `.d.ts`) for the upstream package names
  and `@sodax/<name>-sdk`; expect none, and expect the public types inlined. `apps/node-cjs` still loads.
  Each consumer's build also runs `scripts/check-dist-node-globals.mjs`, which fails on any
  unguarded Node-global read in its `dist`, bundled vendor code included. If the declarations need the
  upstream types, make upstream an optional peer with the range `*` (npm refuses to install next to a
  version outside a narrower range): `scripts/check-dist-optional-peers.mjs` then fails on any runtime import.
- Browser check: `pnpm --filter ./apps/demo e2e` (no spend: a throwaway key, no transaction) must
  pass on every slimming pull request; it is not one of the live checks batched for later.
- Measure after with the §2 method, and run `pnpm --filter @sodax/sdk size:check` with the
  baseline env from `ci.yml`. Bundling the private package moves its code into the SDK tarball, so
  the tarball can grow while the install closure shrinks; if it passes the baseline, raise the
  baseline in `ci.yml` in the same pull request with a one-line reason, and report the delta.
- PR body: a before/after table (slice, package, install closure), what the parity suite covers,
  licensing notes, type-level and runtime breaks, the live checks not run here with exact
  commands (`apps/node` smoke script, `apps/demo` wallet flow), and the other in-flight slimming
  pull requests it conflicts with on shared files (`pnpm-workspace.yaml`, tsup and knip configs,
  `scripts/ai-drift-scope.mjs`, root `AGENTS.md`, the migration guide) and their merge order.
