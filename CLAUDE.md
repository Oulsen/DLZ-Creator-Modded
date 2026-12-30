# DLZ Creator Modded: working with Claude Code

@AGENTS.md

`AGENTS.md` above holds the project's rules. The rest of this file is only for the maintainer's own
sessions (GitHub user `Oulsen`), where "the user" is the maintainer. If you work for anybody else, or are
not sure, ignore it. A new rule for everyone goes into `AGENTS.md`, not here.

## Reviews and models

- The device review is the `device-review` skill. Its tiers: no agent for tests-covered changes and
  other mod logic, which Claude reads against the skill's brick checklist; 1 blind brick reviewer for
  a sensitive path; 2 reviewers, all at once, for new write paths and boot routes. Reviews are kept
  lean (Pro plan): no more agents than the tier asks. The reviewers are `general-purpose` agents; the
  skill's "mid-size model" is `model: sonnet`, its "large model" `model: opus`.
- Every PR: open it → `/code-review` → fixes → the user merges. Right after opening it, run `/code-review`
  on the PR (Claude Code's built-in review skill), so the whole diff is read; a docs-only PR gets
  no agent, Claude reads it for consistency and correctness instead, unless it changes the rules or
  guides themselves (`AGENTS.md`, "The rules themselves"): that always gets a reviewer. Claude checks the fixes itself,
  no second agent pass.
- A PR that changes the mod or anything else that runs on the mixer adds two steps before the merge:
  the device review on the PR's final diff, then a drop-in of its branch on the dev card
  (`dev/push.sh`) that the user looks at.
- That drop-in: ask one question that names the build and both things, copying it to the card and
  restarting the mixer. After the user's yes in chat, which counts for that build only, run
  `dev/push.sh --restart` yourself: the mixer restarts from software and installs the build, nobody
  uses the switch. The script restarts it right after the copy, without a pause: say just before you
  run it that the mixer is about to restart, so the speakers can be turned down. Never while the mixer
  records: `push.sh` stops by itself when the recording goes to the SD card, but does not see one that
  goes to a USB drive, so the question also says that nothing may be recording.
- A milestone's issues of one area share one branch and PR: coded side by side by agents in their own
  worktrees, one commit per issue, then one `/code-review`, one device review at their highest tier
  and one drop-in with a checklist. The next PR is coded while the user looks at the last.
