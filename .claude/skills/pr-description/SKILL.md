---
name: pr-description
description: Writes pull request descriptions for sodax-sdks from the repo's PR template. Use when creating a PR, writing a PR description, summarizing changes for a pull request, or when asked to describe what a branch does.
---

# PR description

1. Fetch `origin/main`, then read the change with `git diff origin/main...HEAD` and `git log origin/main..HEAD --oneline`.
2. Read `.github/PULL_REQUEST_TEMPLATE.md` and fill in every section of it. Keep its headings.
   - **Issue:** `Closes #N`, `Fixes #N` or `Resolves #N`. The "Issue linked" check fails without one unless the PR has the `no-issue` label. If you don't know the issue, ask; don't guess a number.
   - **Evidence:** each acceptance criterion of the issue with its proof, plus the exact commands that ran and their real outcome. Say which criteria nobody checked. If a check did not run, say so.
   - **Documentation:** name the docs the change updated, or give the reason none are needed. JSDoc, `packages/skills` and pages on the `unpublished` list in `scripts/docs-pages-map.json` don't satisfy the docs check.
   - **Checklist:** tick only what is true for this diff.
   - Labels that waive a check (`no-issue`, `docs-not-needed`) are the maintainers' decision: name the one the PR needs and why, and don't apply it.
3. Suggest a title in Conventional Commits form, e.g. `fix(sdk): …`. It becomes the squash commit, and `Lint PR` checks it. On a branch with one commit, that commit's subject must equal the title, so say when it has to be amended.
4. Show the user the title and the description, and say whether the branch still has to be pushed. Push and create the PR only after they confirm:

   ```bash
   git push -u origin HEAD
   gh pr create --base main --title "<confirmed title>" --body-file <file with the description>
   ```

5. Give the user the PR URL.
