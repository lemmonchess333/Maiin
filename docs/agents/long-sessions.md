# Long sessions nobody is watching

What holds a session to its work when the owner is not reading along, what
that does not cover, and the text to start one with. Set up on 21 December
2026 from the claude.dev guide,
[Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/).

Read this before you change a hook, a deny rule or `scripts/check.sh`, or
to hand over a big task.

## What stops what

| Risk                                                             | What stops it                                                                      | Where                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------- |
| Work thrown away, a force push, a deploy or a purge from a shell | Deny rules                                                                         | `.claude/settings.json`                        |
| The same, written another way (`git -C <dir> reset --hard`)      | The guard hook, which refuses rather than asks, since nobody is there to answer    | `.claude/hooks/guard-worktree-overwrite.sh`    |
| Finishing on a change that does not hold up                      | The Stop hook runs the fast checks and sends the session back, three times at most | `.claude/hooks/on-stop.sh`, `scripts/check.sh` |
| A commit nobody checked                                          | The verification stamp says so                                                     | `docs/agents/verification-stamps.md`           |
| Work that breaks something else                                  | `npm run verify` before a push, then CI: a merge needs `unit` and `emulator-tests` | `docs/agents/ci-cd.md`                         |
| A change that loosens its own checks                             | `guards-from-base.yml` names the edit and runs the base's copy                     | `.github/gate-files.txt`                       |
| A release nobody asked for                                       | The rule that a merge waits for the owner. It is a rule, not a lock: see below     | `CLAUDE.md`, CI/CD                             |

## What was left out, and why

- **No deny rule on merging.** The owner merges by asking a session to. A
  rule would take that away, so this one stays a rule in words, and the
  setting that would enforce it is on GitHub (below).
- **No deny rule on editing the checks.** The owner has the hooks and the
  settings changed by asking, too. An edit to one is named on its pull
  request instead.
- **No CODEOWNERS.** GitHub never asks an author to approve their own pull
  request, and every pull request here is the owner's, so it would name a
  reviewer who cannot review. `gate-files.txt` does the job.
- **`scripts/check.sh` is not a CI job.** CI runs everything in it and more.

## What it cannot see

- A deny rule reads the text of a command. The same program started
  another way is not covered.
- Hooks and deny rules load from this repository in a session with this
  repository alone. A cloud thread of a Project loads neither, so CI is
  what holds there.
- The fast checks are about 90 seconds of the quarter of an hour that
  `npm run verify` takes. `scripts/check.sh` lists what it leaves out.

## The owner's side

Settings a session cannot or should not change:

- **GitHub, Settings → Rules → main:** require a pull request before
  merging (no approvals needed), add `emulator-tests` beside `unit`, and "Do
  not allow bypassing" for admins. Today a merge needs green checks, but not
  a pull request, and an admin can pass `emulator-tests` by. It is console
  check 17 on the [launch list](../qa/launch-list.md).
- **GitHub, Settings → Environments → production:** deployment branches
  limited to `main`. Adding yourself as a required reviewer would also hold
  every release for a tap, on top of the merge.
- **The cloud environment:** limited network access rather than full, with
  the hosts this project uses.
- **On your own computer, if you use one:** `/doctor prompt-audit`,
  `/permissions` for old allow rules, and `/sandbox`.

## A prompt to hand over a big task

```text
[What needs to happen, why, and what is out of scope.]
Done means scripts/check.sh and npm run verify pass, and
.claude/skills/verify/SKILL.md has been followed for what the app shows.
Solve the problem, not just the cases the tests cover.
I won't be around: make the small decisions yourself and commit as you go.
If you cannot reach something or a test looks wrong, push what you have and
say what is blocking you.
Before the pull request, have one subagent review the diff against
REVIEW.md from main, and a second check its findings. Fix what holds up.
One round.
Open a draft pull request with how you tested it, what you decided, the
risk, and how to undo it. Leave the merge to me.
```

## Instructions for a Project

Its cloud threads load `CLAUDE.md` but no hooks or deny rules, so these say
it in words:

```text
This project is Tropos, in lemmonchess333/Maiin.
Done means npm run verify passes and .claude/skills/verify/SKILL.md has
been followed; include the output when you report back.
Off limits unless the task is about them: .claude/hooks, .claude/settings.json,
scripts/check.sh, .github/workflows, .husky, and the files
.github/gate-files.txt lists. They decide what passes. If one looks wrong,
stop and say so.
Ask before a merge (it releases to production), a TestFlight build, or
anything that writes to production data. Open a draft pull request.
```
