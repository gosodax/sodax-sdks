# PR readiness: review, gates, CI, ordering

An opened pull request is treated as ready to merge. These rules say what that means for any agent or person opening one in this repository. They add to [`CONTRIBUTING.md`](../CONTRIBUTING.md#pull-requests) and the [issue workflow](issue-workflow.md); they do not replace either.

## 1. Review until clean

Before opening the pull request, review the whole branch diff against its base and fix what the review finds.

- Run the review at medium effort. Prefer a reviewer model other than the one that wrote the change: Codex GPT 6.2 Sol at medium effort when it is available, otherwise Claude Opus 5.5 at medium effort. For SDK changes, also walk the `review-core-sdk` skill (`.claude/skills/review-core-sdk/`).
- Fix every blocking finding, commit, and review again. Stop when a pass finds nothing blocking, or after three rounds.
- If the third round still finds something blocking, do not open the pull request as ready: open it as a draft and list the open findings.
- In the PR body, say which reviewer ran, how many rounds it took, and what each round found and fixed.

## 2. Run the CI-equivalent gates locally

Run what CI runs, not only what the change seems to touch, and record the outcome of each command in the PR's Validation section. The blocking jobs in `.github/workflows/ci.yml` (`No private hosts`, `Docs site`, `Build and Test`), `security.yml` and `docs-drift.yml` are the source of truth: walk their `run:` steps in order and run each one locally; when this list and the workflows differ, the workflows win:

- **No private hosts:** the `git grep` in the `private-hosts` job.
- **Build and Test** (it passes when the jobs listed in its `needs` pass; these are their commands): `pnpm install --frozen-lockfile`, `pnpm check:circular-deps`, `pnpm check:type-casts`, `pnpm build:packages`, `pnpm check:knip`, `pnpm check:lint`, `pnpm check-exports`, `pnpm check:api`, `pnpm --filter @sodax/sdk size:check` (with the job's baseline env), `pnpm checkTs`, `pnpm check:ai`, the filtered app build, `pnpm --filter node test-libs`, `pnpm --filter example-next-js-16 verify-only`, `pnpm --filter ./apps/demo e2e:boot`, `pnpm test`.
- **Docs site:** `pnpm check:doc-links`, `pnpm check:docs-nav`, `pnpm check:docs-pages`, `pnpm check:docs-examples`, `pnpm check:ai-dev-files`, `pnpm check:tracked-files`, `pnpm check:dependency-boundaries`, `pnpm check:inline-comments`, `pnpm check:example-imports`, and `pnpm docs:validate` (CI runs it on every pull request).
- **Docs Drift:** `.github/scripts/check-docs-drift.sh` against the base branch.
- **Secret scan:** gitleaks at the version `security.yml` pins, with both configs and the same flags: `gitleaks dir . --config .gitleaks.toml --redact --no-banner`, then the same with `.gitleaks-strict.toml`. `dir` mode also scans git-ignored files such as `.env`, so run it on a clean checkout, and never paste a finding into a pull request: report pass, or fix and re-run. Run Semgrep with the `security.yml` rule set when the change adds source code, and OSV-Scanner on `pnpm-lock.yaml` (head against base) when the lockfile changes.

A gate that cannot run in your environment (no network, missing binary, not enough memory) is reported as not run, with the reason. Never report it as passing.

## 3. Ready means green on GitHub

Local gates are necessary, not sufficient. After opening the pull request, wait for its checks and fix every blocking failure. Report the pull request as ready only once GitHub CI is green; until then, report it as open with the failing check named. Advisory checks (e2e, AI drift, Plan check) are reported as they are, not fixed by bypass labels, which stay maintainer decisions.

## 4. Order parallel pull requests

When several pull requests are in flight against the same base and touch shared files (root `AGENTS.md`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, tsdown configs, `knip.json`, `public-api.txt` records, migration guides, `scripts/ai-drift-scope.mjs`), they must merge in sequence without conflicts resolved by hand at merge time:

- Stack them (each pull request based on the previous branch), or rebase each one onto the base after the previous one merges, and re-run the gates.
- In each PR body, name the pull requests it conflicts with and the order they should merge in.

## 5. Load it in a browser

Node-based gates cannot see what a browser app sees when it imports a package. When a change touches code that browser apps load (any published package's runtime source, a private package bundled into one, a dependency of either, or a build config), run the no-spend demo e2e, `pnpm --filter ./apps/demo e2e` (a throwaway key, no transaction), and record the result. It is not a live check and is never deferred to a batched end-to-end run. CI runs only its boot step.

## 6. Say what was not verified live

Sandboxes often cannot reach mainnet RPCs, relays or browser wallets. When a change needs a live check that was not run, list it under "Not verified here" in the PR body with the exact command or demo flow that verifies it (for example an `apps/node` smoke script or an `apps/demo` wallet flow). A maintainer can batch these into one end-to-end run after a series of related pull requests lands; the PR body says when that is the plan. Live runs that need a funded wallet are run by the maintainer with their own key; never ask for a seed or key in chat, an issue or a pull request.
