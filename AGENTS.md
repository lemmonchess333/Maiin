# AGENTS.md — Tropos

Guidance for AI agents (Codex et al.) working in this repo. Claude Code reads
`CLAUDE.md`; this file is the equivalent entry point for other agents.

## What Tropos is

An adaptive fitness PWA: React 19 + TypeScript 5.9 + Vite 8, Tailwind CSS v4,
React Router v7, Firebase 12 (Auth/Firestore/Functions/Storage), Recharts,
MapLibre, Framer Motion, Capacitor (iOS; Android planned). Path alias `@/` → `src/`.

## Commands

```bash
npm run dev          # local dev server (Vite)
npm run build        # tsc check + production build  — must pass before submitting
npm run lint         # ESLint (TS/TSX only; functions/ is excluded)
npm run test         # Vitest unit tests
npm run test:e2e     # Playwright E2E
npm run verify       # lint, form-art checks, build, unit tests — the pre-handback gate
```

Run `npm run verify` (lint, the two form-art checks, build, then the unit
tests — `package.json` has the exact chain) before you hand work back.

## Repo conventions

- **Components:** default export, PascalCase filename.
- **Hooks:** named export, `use` prefix, camelCase.
- **Lib functions:** named export, camelCase.
- **Tests:** colocated in `__tests__/`, `*.test.ts(x)`.
- **Icons:** `lucide-react`, individual imports only, except the drawn set in `src/components/icons/` (the tab bar's icons, the avocado) and `ui/BrandMark.tsx`.
- **Toasts:** `sonner` (`toast.success()` / `toast.error()`).
- **Class names:** `cn()` (`clsx` + `tailwind-merge`).
- `functions/` is plain CommonJS JS (not part of the TS/ESLint config). Every
  HTTP/trigger Cloud Function **must** declare `maxInstances` via `runWith` —
  see the deploy + safety notes in `CLAUDE.md` before touching `functions/`.
- Do **not** open a pull request unless explicitly asked.

## Design work — READ THIS

Anything visual follows the Tropos design system, so the app keeps one
style. The living reference is **[`DESIGN_GUIDE.md`](./DESIGN_GUIDE.md)**
(historical decision log in [`docs/DESIGN_DECISIONS.md`](./docs/DESIGN_DECISIONS.md),
art/photo rules in [`docs/ART_DIRECTION.md`](./docs/ART_DIRECTION.md), live
component gallery at `/dev/ui` in dev/test builds):

- **The floors are fixed:** 44px touch targets, WCAG AA contrast, readable
  text, a still version under Reduce Motion, a solid fallback under Reduce
  Transparency, light AND dark both working, and a design that holds for
  1000+ users (cold-start, empty and sparse states get the same care as the
  happy path).
- **The rest is the house style as it stands:** the five domain colours with
  one meaning each (purple lifting, coral running, orange food, teal water,
  gold PRs; chrome neutral), two fonts (Barlow 400–700 for UI copy, inline
  `font-mono` numbers, and everyday `font-figure` KPIs; Archivo Variable
  `font-arena` for Arena display/finish/live HUD surfaces only; both
  `tabular-nums`), the primitives (`Button`, `IconButton`, `Banner`,
  `BottomSheet`, `Dialog`, `Card`, `.ds-input`), named motion tokens
  (`src/lib/motion.ts`), and tokens rather than hex (Tailwind classes, or
  `THEME` from `@/lib/theme` for charts and SVG). Follow it by default.
- **To do something new, change the style, not one screen.** Better motion,
  3D, video or haptics are welcome. Write the new rule into `DESIGN_GUIDE.md`
  in the same change, update the test that pins the old one, and say where
  else it applies. A one-off look on one screen is the thing to avoid.

Source of truth for tokens: `src/styles/tokens.css`, `src/index.css`,
`src/lib/theme.ts`, `src/lib/motion.ts`, `src/styles/components.css`,
`src/styles/animations.css`, `src/components/ui/`.

## Never report a failure as pre-existing without measuring the baseline

Two task briefs handed over on 2026-08-20 both carried the line _"known
repo-wide failures may already exist in Programme, WeeklyReview, and
unrelated tests."_ Both were false. Measured on `main` at `0bac122`
immediately before the work: **613 files, 7574 tests, 0 failures**, lint
and build clean. Re-measured against exactly the named areas
(`src/features/program/__tests__`, the three WeeklyReview suites,
`blockReviewViewModel`, `src/components/review/__tests__`): **92 files,
1738 tests, 0 failures.** Nothing in the repo claims otherwise either —
no doc, no skipped suite, no pushed branch in that state.

Both briefs also asserted a dirty working tree ("inspect the current
local diff first", "do not overwrite existing Social work in progress")
when the tree was clean and no such branch had been pushed. The two
false premises travel together, which is the tell: the briefs were
written against an **uncommitted local working tree**, and the
"pre-existing failures" were almost certainly that tree's OWN breakage —
the author's in-progress edits — attributed to the repo.

Why this matters more than a wrong sentence: "the suite is already
broken" is the single most effective way to make the next agent skip
`npm run verify`. A real regression then ships green, and the belief
that licensed it is unfalsifiable because nobody re-measured.

So:

- **Measure before you claim.** `git stash && npm run test` on a clean
  tree gives you the baseline in one command. Quote the numbers.
- **Suspect your own diff first.** If a suite fails and your changes are
  uncommitted, the null hypothesis is that you broke it — not the repo.
- **Never carry a failure claim forward from a previous session.** The
  tree it described is not the tree you are on.
- **A failing baseline does not excuse skipping the full run** — it
  raises the bar, because now you have to show the same set failing
  before and after.
