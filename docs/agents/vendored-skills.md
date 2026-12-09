# Vendored skills

Most skills in `.claude/skills/` are copied from other repositories. This
records where each came from, which version is here, and what this repo
changed in it. With that, an update check is one `diff -r` against upstream,
and the local changes are carried into the next copy instead of being lost.
`lock-decision`, `screen-critique`, `verifier-tropos-web` and `verify` are
this repo's own and are not listed.

## mattpocock/skills

- **Skills:** ask-matt, code-review (here `code-review-matt`),
  codebase-design, diagnosing-bugs, domain-modeling,
  git-guardrails-claude-code, grill-me, grill-with-docs, grilling, handoff,
  implement, implement-spec, improve-codebase-architecture, pr, prototype,
  research, retro, setup-matt-pocock-skills, setup-pre-commit, tdd, teach,
  to-questionnaire, to-spec, to-tickets, triage, wait-what, wayfinder,
  wizard, writing-for-agents
- **Not copied:** migrate-to-shoehorn and scaffold-exercises, which are for
  Matt's TypeScript courses, and the `in-progress` bucket.
- **Source:** [mattpocock/skills](https://github.com/mattpocock/skills),
  `skills/<bucket>/<name>/`
- **Version here:** main at commit `4ae2317` (2026-10-31), after v1.3.2.
  Updated 2026-11-09 from v1.3.1 (`24fe0ef`).
- **Local changes:**
  - `prototype` asks before creating its throwaway branch where the session
    is limited to a designated branch (`d11a8b7c`).
  - `code-review` is renamed `code-review-matt`, folder and `name:` both,
    because Claude Code has a built-in `code-review`. The two do different
    jobs: the built-in hunts correctness bugs, Matt's checks the diff
    against the repo's written standards and against the spec or ticket it
    came from. The references in `ask-matt`, `implement`, `implement-spec`
    and `tdd` say `code-review-matt` to match, `implement`'s Skill call
    included.
  - `pr` opens with one line saying `.github/PULL_REQUEST_TEMPLATE.md` keeps
    its sections, with the skill's template filling its Summary and Test
    plan.
  - Each skill's `agents/openai.yaml` (Codex metadata) is left out.
- **Older copies kept:** caveman and zoom-out are the May 2026 copy
  (`5d84a020`). Upstream removed both in v1.0.

## emilkowalski/skills

- **Skills:** animate, animate-expo, animation-performance,
  animation-vocabulary, apple-design, ask-emil, ask-sonner, break-ui,
  choreograph, emil-design-eng, find-animation-opportunities,
  fix-layout-shift, gestures, improve-animations, learn-taste,
  mobile-native, pick-ui-library, prototype (here `prototype-emil`),
  remove-animations, review-animations, write-swift
- **Source:** [emilkowalski/skills](https://github.com/emilkowalski/skills),
  updated 2026-12-06 to commit `f2a50de` (every skill here, and three new
  ones added by name the same day: ask-emil, fix-layout-shift, learn-taste);
  before that 2026-11-09 to commit `715c180` (four
  new skills: animation-performance, choreograph, gestures,
  remove-animations); first installed 2026-10-05 with
  `npx skills@latest add emilkowalski/skills --agent claude-code --copy`.
  `skills-lock.json` records each skill's source, hash and, since the
  2026-12-06 update, the commit it was copied at.
- **Not copied:** nothing. Every skill upstream had at `f2a50de` is here.
- **Local changes:**
  - His `prototype` is renamed `prototype-emil` (folder and `name:`),
    because Matt's `prototype` already holds that name. Its entry is left
    out of `skills-lock.json`, so the CLI won't write it back over Matt's.
  - `ask-emil` says `/prototype-emil` in the two places upstream says
    `/prototype`, so its router sends a session to Emil's, not Matt's.
  - `learn-taste` opens with one line naming `DESIGN_GUIDE.md` as this
    repo's design rules file. Upstream writes to a `DESIGN.md` and creates
    one where it is missing, which here would be a second rule file.
  - `fix-layout-shift/Untitled` is upstream's own stray file, kept so the
    copy still matches.

## graphify

- **Source:** [`graphifyy` on PyPI](https://pypi.org/project/graphifyy/)
  (Graphify-Labs/graphify), written by
  `graphify install --project --platform claude`
- **Version here:** about 0.9.32, the release current when #1831 installed it
  on 2026-08-01. The install recorded no version.
- **Local changes:** `SKILL.md` gives the subagent step at normal volume
  (#2558). The installer's hooks in `.claude/settings.json` and its CLAUDE.md
  section were also rewritten (#1831).

## react-doctor

- **Source:** [`react-doctor` on npm](https://www.npmjs.com/package/react-doctor),
  `dist/skills/react-doctor/`
- **Version here:** skill 1.2.0, from package 0.9.14
- **Local changes:** none

## llm-council

- **Source:** not recorded. Added 2026-04-01 (`8151c9e9`).
- **Local changes:** none known

## gstack

- **Source:** git submodule, [garrytan/gstack](https://github.com/garrytan/gstack)
- **Version here:** commit `4a77cc2c` (v0.5.0, 2026-03-16). Cloud sessions
  don't check it out.
- **Local changes:** none

## Updating

- **mattpocock/skills:** clone it, copy each skill's folder over ours without
  `agents/`, and re-apply the local changes above. Then check that every skill
  the copies call is installed: `grep -rn 'Skill tool with' .claude/skills`.
  Copy upstream's `code-review` into `code-review-matt` and rename it there
  (see the local changes above). `/clear`, `/compact` and `/kill` in the
  copies are Claude Code commands, not skills.
- **Formatting:** `.prettierignore` keeps the commit hook's formatter off
  every copied skill, so the copies stay as upstream wrote them. Before it
  did, the hook reworded v1.3.1's new copies, and in `to-questionnaire` it
  merged an example's last line into its closing tag. A new repo-owned
  skill needs its own `!` line there to be formatted.
- **The glossary file:** this repo's is `GLOSSARY.md`, the name upstream's
  domain skills use (it was `CONTEXT.md` until 2026-10-04), so the copies
  need no mapping. `docs/agents/domain.md` says what is in it.
- **react-doctor:** `npm pack react-doctor@latest`, then copy
  `package/dist/skills/react-doctor/`. `npm run doctor` already runs the
  latest CLI, so only the skill text can fall behind.
- **emilkowalski/skills:** `npx skills@latest update -p -y`, then copy
  upstream's `prototype` over `prototype-emil` by hand and set its `name:`
  again. Check `git status` afterwards: the CLI installs any skill it finds
  under its own name, so a new upstream skill that shares a name with one
  here will overwrite it. It also writes a second copy of every skill to
  `.agents/skills/`, which this repo does not keep: delete `.agents/`. Then
  check that each skill a copy points to is here:
  `grep -rhoE '\.\./[a-z-]+/SKILL\.md' .claude/skills | sort -u`.
  The update writes upstream's text back over `ask-emil` and `learn-taste`,
  so re-apply their local changes above. Add a new upstream skill by name,
  `npx skills@latest add emilkowalski/skills --agent claude-code --copy -s <name> -y`,
  never with `update --discover`: that installs upstream's `prototype`
  too, over Matt's.
- **graphify:** updating means re-running its installer, which rewrites the
  hooks in `.claude/settings.json` and the CLAUDE.md graphify section. Diff
  both before committing, and re-apply the `SKILL.md` change above.
- **gstack:** compare the pinned commit with
  `git ls-remote https://github.com/garrytan/gstack HEAD`. Its newer ship and
  deploy skills merge pull requests themselves, while merges here wait for
  the owner's go.
