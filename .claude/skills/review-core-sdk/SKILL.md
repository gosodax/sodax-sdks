---
name: review-core-sdk
description: 'Use when reviewing a change, diff, or PR to the SODAX core SDK (packages/sdk plus the type and wallet packages it touches) — checking correctness, scope, architecture, types/safety, tests, source-derived config, secrets, and AI-doc faithfulness before it lands. Triggers on "review this SDK change", "review the diff/PR", "code review for the sdk", "is this ready to merge".'
---

# Reviewing a Core SDK Change

Run the gates in `.github/pr-readiness.md` first and read their output. This pass covers what they cannot see. Verify every claim against `src/`; a finding you cannot reproduce against the diff is not a finding.

1. **Scope.** Diff against the pull request's base. Anything outside the stated task is a defect.
2. **Money paths.** Validation, amounts, decimals, addresses and signing are not weakened, and each touched chain family is checked against its own behaviour.
3. **Boundaries.** Chain-specific work goes through `this.spoke`; a feature names no chain or chain type; reusable logic sits in `utils/`, entities or spoke services, not in the feature service.
4. **Config.** No chain or token list is copied into feature code; it comes from `ConfigService` or `@sodax/types`.
5. **Errors.** Public operations return `Result<T>` and fail with a `SodaxError` whose `feature` and `code` are right for the caller.
6. **Tests.** New behaviour is tested beside the code, including edge cases; a new EVM spoke is in `TEST_CHAINS`.
7. **Public API.** Every line in a `public-api.txt` diff is intended, `packages/skills` matches it, and a v3 break is in the migration guide.
8. **Wiring.** Token, chain, wallet and feature work followed its skill.

Cite `file:line` per finding and separate must-fix (correctness, safety, gate failures) from nits.
