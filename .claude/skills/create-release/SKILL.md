---
name: create-release
description: 'Cut an `@sdks@` release of the @sodax/* packages in rc mode (`X.Y.Z-rc.N`, a GitHub pre-release published under the npm `rc` tag) or stable mode (`X.Y.Z`, under `latest`): sync the `release` branch with `main`, bump every package through `pnpm release` (which runs `scripts/bump-versions.sh`), commit, push, then create the GitHub Release with notes from the changelog-from-prs skill. It ends with a Slack announcement to copy and paste. Use when the user says "cut a release", "bump to the next rc", "release 2.4.0", "merge main into release and bump", "create the GitHub release", or asks for Slack release notes between two versions.'
---

# Create Release

Operational companion to [`packages/RELEASE_INSTRUCTIONS.md`](https://github.com/gosodax/sodax-sdks/blob/main/packages/RELEASE_INSTRUCTIONS.md), which is the source of truth when the two disagree.

## 1. Pick the mode and version

```bash
git fetch origin --tags
node .claude/skills/create-release/scripts/release-state.mjs
```

The script compares versions the way `pnpm release` does, where a stable version outranks its rcs. Its `base` is the higher of the version on `origin/release` and the newest tag.

- **rc mode:** use `nextRc`. If `needsLineChoice` is true (the base is stable), ask which line comes next, for example `2.5.0-rc.1` or `3.0.0-rc.1`. Don't guess.
- **stable mode:** use `stable`, or take the version from the user.
- **`manifestTagged` is false:** an earlier bump was pushed but never released. Ask whether to release that version as it is, by skipping to step 4, or to bump past it.
- Say which mode and version you're using before you change anything.

## 2. Sync `release` with `main`

```bash
git checkout release
git pull --ff-only origin release
git merge --no-ff origin/main --no-edit
pnpm build:packages            # before any commit: the pre-commit checkTs reads the built dist
```

- **Conflict on `export const CONFIG_VERSION` in `packages/types/src/index.ts`:** keep `main`'s doc comment and either version line, since the bump rewrites the value. Then run `pnpm build:packages`, and only after that `git add` the file and run `git commit --no-edit`.
- **Any other conflict:** stop and show it to the user. Don't resolve source conflicts on your own.

## 3. Bump, commit, push

```bash
pnpm release <version>         # runs scripts/bump-versions.sh behind the release guards; writes release-notes.md
git diff --stat                # expect only packages/*/package.json and packages/types/src/index.ts
git add packages/
git commit -m "chore: release @sdks@<version>"
git push origin release
```

- **The commit hook** runs `checkTs`, `build` and `test`, so give the commit a 10-minute timeout.
- **If a check fails,** fix the cause or stop and report it. Never pass `--no-verify`.
- **If `pnpm release` refuses,** relay its message. It refuses when the tree is dirty, a branch is stale, `main` is unmerged, or the version doesn't move forward.

## 4. GitHub Release (by default)

Create the release on every run unless the user opted out ("do not create release", "no GitHub release"). If they opted out, stop after the push. The release creates the `@sdks@<version>` tag, and that tag starts the npm publish.

1. Invoke the **changelog-from-prs** skill for `<version>`. Its notes run from the last stable tag, so an rc's notes include every earlier rc.
2. **rc mode:** use the header `## @sdks@X.Y.Z-rc.N — <date>`, and compare its bump recommendation with the `X.Y.Z` line instead of the rc number. Drop the recommendation blockquote from the notes.
3. **Stop and ask instead of releasing** if the notes have a `❓ Uncertain` entry, or, in stable mode, if the recommended bump is larger than the requested version.
4. Write the notes into `release-notes.md` (gitignored), replacing what `pnpm release` wrote, then run:

```bash
gh release create "@sdks@<version>" --target release --title "@sdks@<version>" \
  --notes-file release-notes.md --prerelease   # rc mode only; omit for stable
```

After that:

- **Publish approval:** a maintainer has to approve the `npm-publish` environment before anything reaches npm. Say so.
- **Stable mode:** remind the user to run the `npm deprecate @sodax/libs@<version>` step in RELEASE_INSTRUCTIONS.

## 5. Slack announcement (always)

Follow [SLACK.md](SLACK.md). By default an rc announcement covers changes since the previous rc, and a stable one covers changes since the previous stable tag. If the user names a baseline ("from rc.1 to rc.3"), use that instead.

## Report back

- **Version and commits:** the new version, the merge commit, the release commit, and the range that was pushed.
- **Conflicts and hook failures:** any conflict you resolved and how, and any hook failure and its fix.
- **Release:** the GitHub Release URL, or why it wasn't created.
- **Notes:** the changelog shown in a `markdown` block.
