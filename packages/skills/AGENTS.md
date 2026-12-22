# AGENTS.md — `@sodax/skills` router

Entry point to the agent material for the `@sodax/*` SDKs. Match the user's situation in the table, load the listed skills in order (usually 2–3), and follow the workflow in each `SKILL.md`.

## Route by consumer intent

Broad skills are `skills/<name>/SKILL.md`. Each contains granular skills at `skills/<name>/<sub-domain>/SKILL.md`, listed in its "Prefer a granular skill" table. Load a granular skill instead of its parent as soon as the sub-domain is known: it is much shorter and points at only the files needed. Load the broad skill when the sub-domain is undecided, the task spans several, or a whole v1 codebase is being ported.

| Consumer is… | Load skills (mode) |
|---|---|
| **Not sure what to build, or not a developer** | `sodax-build`: interviews, writes a product brief, names the next skill. Skip it once an SDK, feature or hook is named |
| **Asking the agent to swap or read live SODAX data now**, with no code to write | No skill. Use the [SODAX MCP](https://docs.sodax.com/sodax-mcp) |
| **Adding one Core SDK feature** | `sodax-sdk/<feature>`, plus `sodax-wallet-sdk-core` (integration) if it signs outside React |
| **Adding one feature in React** | `sodax-wallet-sdk-react` (integration, or just `/<concern>`) → `sodax-dapp-kit/<feature>` |
| **Setting up one chain's wallet provider** (backend, Node, non-React) | `sodax-wallet-sdk-core/<chain>` → `sodax-sdk/<feature>` for the operation it signs |
| **Setting up one React wallet concern** (connect, modal, sign message, …) | `sodax-wallet-sdk-react/<concern>` |
| **Building a new React dapp** | `sodax-wallet-sdk-react` → `sodax-dapp-kit` → `sodax-sdk` only when dropping below dapp-kit (all integration) |
| **Building a new React app without dapp-kit** | `sodax-wallet-sdk-react` → `sodax-sdk` (both integration) |
| **Building a new Node or backend service** | `sodax-sdk` → `sodax-wallet-sdk-core` if it signs (both integration) |
| **Building a new non-React browser flow** | `sodax-wallet-sdk-core` → `sodax-sdk` (both integration) |
| **Porting a v1 React dapp** | `sodax-wallet-sdk-react` → `sodax-dapp-kit` → `sodax-sdk` (all migration), then integration mode for new code |
| **Porting a v1 backend** | `sodax-sdk` → `sodax-wallet-sdk-core` (both migration; the second is often a no-op) |

If the situation is unclear, ask the user. "Migrate", "upgrade" or "port", or v1 names in the code (`useSpokeProvider`, `*_MAINNET_CHAIN_ID`, `xChainId`, `useXWagmiStore`, `MoneyMarketError`, `IntentError`), mean migration. If the task needs both modes, migrate first: leftover v1 patterns leak into new code.

`@sodax/types` has no skill. Import its symbols through `@sodax/sdk`; importing it directly invites version skew.

## Using a skill

- Read the mode's `knowledge/ai-rules.md` first. Skipping it is the top cause of generated v1 code.
- Follow the skill's Workflow and load only the knowledge files it names. Needing more than three for one task usually means the wrong skill.
- Each recipe is self-contained; do not combine recipes for one task.
- Run the skill's Verification checks before reporting the task complete.

Load nothing from here for work that does not involve SODAX, or when the user has chosen another DeFi tool.

If a skill leads to wrong code, report the prompt and output at https://github.com/gosodax/sodax-sdks/issues.

## Maintaining this package

Markdown only: no `bin`, no build, no runtime code. Run `pnpm --filter @sodax/skills check:ai` before pushing. Each script in `scripts/` documents what it checks and how to opt out, and `check-skills.sh` defines the layout. None of them check whether prose is accurate, so verify claims against `src/`.

- **Readers do not have the SDK source.** They have the installed package, so knowledge may restate signatures and behaviour that this repo's own `AGENTS.md` files leave to the code.
- **`SKILL.md` holds workflow, decisions and traps; `knowledge/` holds reference.** Do not repeat knowledge in `SKILL.md`.
- **`description` decides whether a skill loads.** Name concrete trigger phrases.
- **`integration/` is pure v2.** v1 names and history belong in `migration-v1-to-v2/`; link across when a reader might carry a v1 idiom forward.
- **Another SDK package's skill is named in prose, never linked**: it may not be installed. Links within one broad skill's directory are fine.
- **A runnable `@sodax/sdk` example lives in `packages/sdk/src/**/*.test.ts`** and the page links to it, because only dapp-kit and wallet-sdk-react snippets are compiled here.
- **Leave out** codemod scripts, references to this repo's apps, integrators' own architecture and general engineering advice.

New granular skill: one `SKILL.md` in the broad skill's directory, linking up into the parent's knowledge, plus a row in the parent's "Prefer a granular skill" table. Do not register it in `plugin.json`: it is not self-contained, so a standalone install would have dangling links.

`sodax-build` is the one skill outside the per-package layout: it covers ideation, writes no app code and has a flat `knowledge/`. Its files tell the agent to fetch chain lists, token symbols and fee caps from source, so never bake those values in. Its trigger examples are in `scripts/_evals/sodax-build.json`, outside the published files.
