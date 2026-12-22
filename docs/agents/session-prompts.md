# Session prompts and evidence handoffs

Paste-ready prompts for whole passes, what their last runs found, and the
training evidence behind the engines.

## Prompts

Three paste-ready session prompts live in `docs/agents/`, each carrying its
measured baseline: `visual-pass-prompt.md` for the pixels-only visual pass,
`app-improvement-prompt.md` for the whole-app pass (security, guards,
de-slop, front-end, design), and `training-engine-prompt.md` for lifting and
running (a simulator on the real engine, end-to-end journeys, owner
decisions; its inputs, checked against their sources on 2026-10-07, are in
`docs/training-engine-2026-10/`). The first two
also carry the calls their last run earned. Re-verify their cited lines
before acting; the citations are starting points, not a to-do list.
`app-improvement-pass-2026-09-05.md` is that prompt's first run: what
shipped, what was declined and why, the operator checklist, the open owner
calls with both options measured, and the ratchet baselines it left.
`whole-app-pass-2026-11-10.md` is a narrower pass by one session: what it
fixed, the open follow-list finding and its four-step plan, seven
architecture candidates and five owner calls.

## Training evidence

Training-programming evidence handoffs (integrated 2026-08-09): start at
`docs/training-programming-claude-handoff.md`, which indexes the lifting
and running evidence syntheses, the nutrition-pipeline handoff
(`docs/nutrition-pipeline-claude-handoff.md`, `NUTR-EV-xx`, added
2026-08-11), and their open-issue ledgers
(`LIFT-EV-xx` / `RUN-EV-xx` — deliberately distinct from the plan file's
retention-audit `RUN-0x` and programme-audit `LIFT-0x` vocabularies).
Read the relevant handoff before any lift/run programming change; its
ledger rows without a dated STATUS note have not been re-verified since
2026-08-07.
