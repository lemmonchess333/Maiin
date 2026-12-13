# The unit suite's four variants: what each caught

CLAUDE.md's Testing section says when the variants run and what to do
before pushing. This is why each exists, and how to read the shuffled
one.

Each variant exists because the single-condition run had been hiding a
real defect:

| job             | condition                                         | what it caught                                                                                                                                                             |
| --------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit`          | the ordinary run                                  | —                                                                                                                                                                          |
| `unit-timezone` | Kiritimati, Midway, **Auckland**, both suites     | a DST transition inside a 21-day span cost a race chip a whole week. Auckland is there for the transition, not the offset — neither extreme observes DST, and nor does UTC |
| `unit-locale`   | de-DE, fr-FR                                      | 26 assertions spelling a comma, and a real defect: a `toLocaleDateString(undefined, …)` rendering every saved workout's date in the DEVICE's order                         |
| `unit-future`   | clock +90 days, client AND server suites          | two fixtures dated against a 3-month range pill that would have gone red on a calendar morning                                                                             |
| `unit-shuffle`  | `--sequence.shuffle`, seeds 23 and 5, both suites | three files that passed only from where they sat. Two seeds because neither found all three: 23 catches the first two, 5 catches the third                                 |

## Test order

All three files the shuffle caught held global mutable state, and none
was visible in written order: `WorkoutSessionCompletion.test.tsx` and
`Coachmark.test.tsx` (deleted with the component in FV2, 2026-10-04)
each left a fake-timer group holding jsdom's animation-frame counter AND
motion-dom's batcher shut, so later `toBeVisible()` assertions in the
same file read `opacity: 0`; and `useHomeProgram.test.tsx` asserted a
`vi.mock` factory counter that a module registry runs once per FILE, so
its 0-then-1 was true only when it ran first.

The seeds are FIXED, which pins the ORDER and nothing else. **The job is
not deterministic.** Seed 23 went red on one head and green on the next —
same test, same seed, one branch-update apart — and six local repetitions
never reproduced it. vitest's `seed` seeds the ordering RNG; the worker
pool is separate, so which files are in flight together and how long
each takes come from the machine. Read results accordingly: a GREEN
`unit-shuffle` says those two orders held once on that runner, NOT that
they are clean; a RED one is worth chasing but may not reproduce, and the
order replays exactly while the timing does not — so a failure that will
not come back is evidence about the defect's shape (a race), not evidence
the run lied. The seeds stay fixed because a rotating one would catch
more and would also redden an unrelated run on a Tuesday — the same
trade `check-race-dates.ts` already made for this repo.
