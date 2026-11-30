# Slack release announcement

Write the announcement for the SODAX Slack release thread and return it in one fenced `text` block, ready to paste. Keep any notes about it outside the block.

## Collect the changes

Start the range at the previous version's tag. If that version was bumped but never tagged, start at its release commit instead (`git log origin/release -1 --format=%h --fixed-strings --grep='chore: release @sdks@<prev>'`). End the range at the new tag if it exists, otherwise at `origin/release`.

```bash
FROM='@sdks@2.4.0-rc.1'; TO='origin/release'
git log --no-merges --format='%h %s' "$FROM..$TO" | grep -v 'chore: release @sdks@'
gh pr view <n> --repo gosodax/sodax-sdks --json title,body,labels   # when the subject isn't enough
```

- **Stable mode:** build the post from the changelog-from-prs notes when they exist instead of collecting the changes again.
- **What to keep:** changes to published packages, plus docs a consumer would look for. Fold test, CI, comment-trim and refactor PRs into one Maintenance line.
- **What to drop:** `apps/*`-only PRs.
- **Unclear impact:** read the PR body. Don't guess.

## Format (Slack mrkdwn)

```text
@here :rocket: SODAX SDK <version> (pre-release | stable)
<rc: Release candidate for X.Y.Z, published to npm under the `rc` tag. | stable: Published to npm under `latest`.> Changes since <FROM version>:

:sparkles: New
• *<Feature name>*: <one line on what an integrator gets> (#<n>)

:bug: Fixes
• <what now works> (#<n>)

:warning: Breaking changes
<only if a PR is marked `!` / BREAKING, or changelog-from-prs has a 🚨 entry: say what consumer code must change>

:broom: Maintenance
• Docs: <short list> (#<n>, #<n>)
• <tests, comments, refactors on one line> (#<a>–#<b>)

<rc only> :warning: Still a release candidate: do not announce <headline features> publicly until the tech team approves.
```

## Rules

- **Formatting:** bold uses one asterisk (`*x*`), bullets use `•`, and PRs are bare `(#<n>)`. A Slack post is not GitHub Markdown, so don't write `[#n](url)`.
- **Empty sections:** leave out any section with no entries, except `:warning: Breaking changes`. In rc mode, if nothing is marked breaking but a change could break exhaustive `switch` statements or types, mention it outside the block.
- **Counts:** don't state token or chain counts unless you counted them from the diff. If two PRs disagree, leave the count out.
- **Not published yet:** if the tag doesn't exist yet, say outside the block that the version isn't on npm yet.
