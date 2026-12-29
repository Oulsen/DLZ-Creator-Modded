# DLZ Creator Modded: working with Claude Code

@AGENTS.md

The rules above hold for everyone. Below is only what the maintainer's way of working with Claude
Code adds; "the user" is the maintainer. A rule for everyone goes into `AGENTS.md`, not here.

## Reviews and models

- The device review is the `device-review` skill. Its tiers: no agent for tests-covered changes and
  other mod logic, which Claude reads against the skill's brick checklist; 1 blind brick reviewer for
  a sensitive path; 2 reviewers, all at once, for new write paths and boot routes. Reviews are kept
  lean (Pro plan): no more agents than the tier asks. The reviewers are `general-purpose` agents; the
  skill's "mid-size model" is `model: sonnet`, its "large model" `model: opus`.
- Every PR: open it → `/code-review` → fixes → the user merges. Right after opening it, run `/code-review`
  on the PR (Claude Code's built-in review skill), so the whole diff is read; a docs-only PR gets
  no agent, Claude reads it for consistency and correctness instead. Claude checks the fixes itself,
  no second agent pass.
- A PR that changes the mod or anything else that runs on the mixer adds two steps before the merge:
  the device review on the PR's final diff, then a drop-in of its branch on the dev card
  (`dev/push.sh`) that the user looks at.
- A milestone's issues of one area share one branch and PR: coded side by side by agents in their own
  worktrees, one commit per issue, then one `/code-review`, one device review at their highest tier
  and one drop-in with a checklist. The next PR is coded while the user looks at the last.

## The board

When work on an issue starts or finishes, move its card on the board (Todo, Next Version, In
progress; after the merge close the issue with "Fixed in develop, comes with vX.Y.Z." and move it to
Fixed in develop; Released at the release).

## Releases, patches and the version

- A release is a PR `develop` → `main`, fast-forwarded by the user with
  `git push origin <commit>:main` (never the merge button), so `main` and `develop` stay one commit
  (`docs/DEVELOPMENT.md`, "Branches" and "Releases"). Once the milestone's issues are done, it gets
  one final `/code-review` before the fast-forward ("Releases", step 2).
- A patch to the released version (a correction that should not wait for the next release): a
  `patch/...` branch from `main`, a PR into `main` (merge commit, the only method there; same review
  as into `develop`), then right after `main` merged into a `sync/...` branch from `develop`
  (`git merge --no-ff origin/main`, never a squash or a PR: `develop` only squashes), which the user
  fast-forwards `develop` to with `git push origin <commit>:develop`, so `develop` contains `main`
  and the next release still fast-forwards. Docs-only patches get no
  version; one that changes what runs on the mixer is `vX.Y.Z+1` (`docs/DEVELOPMENT.md`, "Patches").
- Right after a release, bump `VERSION` in `develop` as its own PR (`docs/vX.Y.Z-bump`), before any
  other change of the new cycle (`docs/DEVELOPMENT.md`, "Version bump"). The bump PR opens a
  `## vX.Y.Z` section in `CHANGELOG.md`; the release PR and the release notes use the changelog's
  order, as sections.

## UI sandbox (the dev page, http://127.0.0.1/)

- "The dev page" / "the sandbox" = Mackie's mixer UI running on this PC in the device layout, with
  the mod's patches. Start, re-patch, screenshots and stop: the `ui-sandbox` skill
  (`.claude/skills/ui-sandbox/`). Always stop it with the skill's `stop`: ending the background
  task alone leaves node.exe on ports 80/89.
- Details and limits: `notes/modding-guide.md`, section "PC sandbox".
