# Tropos nutrition-pipeline handoff for Claude Code

> Prepared 2026-08-11 against `origin/main` `fd81838c`. Companion to the
> lifting and running handoffs indexed by
> `docs/training-programming-claude-handoff.md`. Ledger IDs are `NUTR-EV-xx`,
> deliberately distinct from the `NUTR-Lx` / `NUTR-Mx` vocabulary already used
> for older nutrition work in code comments — a bare grep must not conflate
> them.
>
> This documents a bug FAMILY found and fixed in one session. It exists so the
> next agent does not re-derive the pattern, and so the parts deliberately
> left undone are not mistaken for oversights.

## The family: a target moved and its derived values did not

Four separate bugs, one shape. A calorie target is chosen or changed, and
something computed FROM it is not recomputed — so two surfaces quote different
numbers for the same plan, and the server scores the user against the one they
were never shown.

This is CLAUDE.md's standing rule ("Persist every mirrored and derived field
in the same write") failing four times in one pipeline. Expect a fifth.

| ID         | Where the target moved                   | What failed to follow                                                                         | Fixed in |
| ---------- | ---------------------------------------- | --------------------------------------------------------------------------------------------- | -------- |
| NUTR-EV-01 | rate-derived target on an aggressive cut | the stored split ignored the essential-fat floor and protein cap the DISPLAY splitter applies | #1960    |
| NUTR-EV-02 | manual `customCalorieTarget`             | macros stayed the formula's; Settings displayed the formula target                            | #1961    |
| NUTR-EV-03 | adaptive-TDEE learned target             | server adherence still scored `profile.targetCalories`                                        | #1961    |
| NUTR-EV-04 | bodyweight (a weigh-in)                  | stored protein/fat, which are defined per kilogram                                            | #1962    |

### Measured consequences, at their true size

Stated precisely because two of these are much smaller than the other two, and
a future reader deciding what to prioritise needs the difference.

- **NUTR-EV-01** — worst reachable body (110 kg, sedentary, "Fast"): stored
  242 g protein vs 168 g displayed; stored split summed 1283 kcal against a
  1267 kcal target. Reaches **0.83%** of a uniform body/age/activity grid.
- **NUTR-EV-02** — a 1400 kcal pin stored macros summing to **2209 kcal** (58%
  over), and Settings rendered **2209** as "Daily target" directly above the
  line reading "Manual target — you set this".
- **NUTR-EV-03** — the biggest scoring impact. Compliant Pro cutter, four
  cadence windows of drift: calorie adherence factor **45.5** instead of 100.
  A single 150 kcal step already clears the ±10% cut tolerance on a small
  target.
- **NUTR-EV-04** — the mildest. Stored protein 26 g high after a 12 kg cut,
  but the adherence rule is `ratio >= 0.9 -> 100`, so it only reaches 0.87
  (96 vs 100). The real defect is that Home's post-workout nudge and the Food
  page quoted targets **26 g apart** on the same day.

## The one architectural change

`splitMacrosForTarget(targetCalories, weightKg, proteinMultiplier)` in
`src/lib/tdee.ts` is now THE macro splitter. `calculateTDEE`, the goal-weight
persist recipe, and the weigh-in patch all route through it. Before, each
site inlined its own arithmetic, which is what let them drift.

`getAdjustedTargets` (`src/lib/phaseNutrition.ts`) remains the DISPLAY
splitter — it adds the day-intensity fat↔carb shift on top. On a rest day with
no tier shift the two must agree exactly; `storedVsDisplayedMacros.test.ts`
pins that equality rather than hand-computed grams, so they cannot drift apart
silently again.

## The activity level counts the plan's running (G1, 24 December 2026)

The target is flat with training inside it (Nutr1), which was only true of
lifting: setup set the activity level from the lift days, so a runner of 25
or 81 km a week was "light" either way. `activityLevelForTraining`
(`src/lib/trainingActivityLevel.ts`) now works it out from the energy of the
plan's ordinary week, including how long the lifting sessions last.

- Setup, Food's offer, the steps' offer and Settings all read that one
  function, over the one reading of the plan (`plannedTraining.ts`).
- **A lifter's level keeps the lift days' step** (batch 5, 25 December 2026,
  proposed). The sum's own ordinary day outside training (1.2 times rest) is
  under nearly everyone measured: 890 adults read by doubly labelled water
  had a median day of 1.63, a quarter under 1.49 and a tenth under 1.40,
  their exercise included (SACN, Dietary Reference Values for Energy, 2011,
  table 10). So the 230 and 690 kcal "high" that batch 4 printed for four and
  six lift days overstate it. Three to five days are left alone. At six or
  more the level comes down one step, very active to active, unless the week
  reaches it from the median day: with some running, or at about an hour and
  a half a session.
- It stays an estimate. No study of lifters by doubly labelled water was
  found, lifting's cost is itself under-measured, and only the learned
  target (Pro) corrects either way.
- The target never moves by itself. A plan that asks for another level is
  offered on Food only where the plan set the level. The card explains
  which lifts and minutes the estimate covers. Both buttons have equal
  weight when the new target is lower.
- `targetEvidence.ts` checks proposed decreases from both the plan and
  steps. These are for adults maintaining weight. A recovery pause, a
  reliable recent weight trend that is steady or falling, or evidence of
  a busier week can prevent a decrease. A failed read cannot authorise
  one. A job is never guessed. The person can keep their target if their
  work keeps them on their feet.
- Completed sessions come from the diary's shared stream for the last
  full local Monday through Sunday. The check compares logged and planned
  minutes of lifting and kilometres run, keeping the larger amount of each
  for this check alone. Steps stay on the device and never become calories.
  The scale uses Progress's confidence rule and requires a recent reading.
  A missing history leaves the formula estimate in place.

## A target under what the body uses at rest is said once (batch 5, 25 December 2026, proposed)

Losing 0.5 kg a week takes 550 kcal off the day, more than a quiet day's
moving about, so a pace picked in setup can leave the target under resting
burn. `src/lib/lowTarget.ts` decides who that is, and Food and Settings,
Nutrition say it in one plain line with the slower pace one tap away. On Food
it is a card under the diary, where the other offers are (§14ay).

- **No floor at resting burn.** It is a comparison of two estimates, and a
  floor there would refuse 0.5 kg a week to most people who train little.
- **One rule with the race build's offer** (`foodAfterTraining.ts`): the
  target on its own, or with a seventh of the plan's ordinary week taken off
  where that is at least a fifth of resting burn. Last week's actual training
  gets a separate check under the same rule, and the copy identifies the
  week used. These estimates are never added together. The way back after a race
  (`resumeCutOffer`) is weighed by it too, so it offers the old pace, or the
  fastest one this line would not then call too low, or nothing.
  The 1,200 floor stands and the target never moves by itself.
- No calorie figure, no warning colour, no verdict: the app does not know
  who is pregnant or has had an eating disorder, so the words are written
  for a reader who has. The only thing offered is more food.
- "Keep this pace" is remembered for that pace and slower ones, and Settings
  reads it too.
- Not in a taper, not where the race build's question about the same pace is
  the one to ask (`useRaceCutOffer`'s `owns`), not for a typed target on
  Food. At a BMI of 35 or more only on the 1,200 floor or more than a tenth
  under rest (Tropos heuristics).

## Deliberately NOT fixed — do not "finish" these without a decision

Each was considered and declined for a stated reason. Re-deciding them from
scratch is wasted effort; changing them is a product call, not a cleanup.

- **The PI's single-discipline ceiling.** A week with only one discipline caps
  the composite load score at 68 (recomp) / 58 (lean bulk). Renormalising onto
  the trained discipline would raise the score of every athlete who skips a
  discipline for a week — a training-policy change with no user signal behind
  it. The COPY was fixed instead (#1959); the reasoning is in a footer block
  in `src/lib/performanceLine.ts`.
  STATUS 2026-08-12 — owner-decided, and the middle path was taken. The SCORE
  still is not renormalised, for the reason above. What changed is the
  QUESTION: the deload trigger now reads `deloadIndex`, which takes the load
  half from the discipline actually trained when exactly one was, so a peak-
  block athlete can be offered a deload. The displayed PI, its saturation, and
  its "Steady" verb are all unchanged by design.
- **The sub-1200 manual override.** `floorTargetCalories` guards the
  rate-derived path only; the sanitizer bounds the override at 0..10000, so a
  target below 1200 is reachable by typing one. That is the user's own number.
  What IS now guaranteed is that the grams reconcile to it and a capped
  protein figure is reported rather than applied in silence.
  STATUS 2026-08-12 — owner-decided: warn, don't clamp. The field now names the
  floor and says why very low targets are awkward; the number is still the
  user's.
  STATUS 2026-09-06 — Nutr3 (plan file): below the essential-fat floor's own
  cost the split cannot reconcile; the number is kept, the protein and carb
  TARGETS render as "—" (no goal) on Home and Food with one shared sentence
  on all three surfaces, and both scoring-target resolvers return null so the
  adherence factor is dropped rather than scored against the typo. Nutr4:
  a manual override now outranks the race taper too (client); the server
  stays taper-blind, pinned inside the cut tolerance by
  `taperScoringTolerance.cross.test.ts`.
  STATUS 2026-11-28 — Nutr4 (plan file): #3591 put a cutter's taper on
  maintenance and kept the carb load for a half marathon and longer, past
  the tolerance, so the server now has the taper
  (`functions/lib/taperNutrition.js`) and scores a race week against the
  average of what its food days were told (`taperedScoringTarget`). The
  same test file now pins the two copies to each other.
- **The calorie target on a weigh-in.** Protein and fat follow bodyweight by
  arithmetic; the calorie target is a training decision — as you shrink, the
  same intake is a smaller deficit, which is the plateau the adaptive-TDEE
  layer exists to answer. A mirror function silently re-cutting calories on
  every weigh-in would make that decision by accident.
  STATUS 2026-08-12 — owner-decided: SURFACE it, don't apply it. The target is
  still never moved silently. `resolveTargetDrift` compares the held target
  against today's maintenance and Settings names both paces ("works out at
  −0.33 kg/wk, not the −0.50 you picked") with a one-tap recalculation that
  fires the shared persist recipe. Suppressed for manual-override and engaged-
  adaptive users, who already have an answer.
  STATUS 2026-12-30: one weigh-in does move it. A weigh-in under a BMI of
  18.5 while the plan is a loss saves the maintenance plan with the weight
  (`weighInProfilePatch`), and Home says so once (`DeficitStoppedSheet`).
  A slip of the finger does that too, so the weigh-in keeps the loss it
  ended (`endedLoss`): the right weight typed over it on any day gives the
  loss back, and so does the next weigh-in where it shows the slip up
  (`lossEndedBySlip`), while the plan is still the one the slip left.
  The learned target keeps the same two limits as the formula's: no deficit
  under that BMI (`learnedGoalOffset`) and never under 1,200 kcal
  (`floorLearnedTarget`), one read back from the profile included, in the app
  and in the server's score (`appliedLearnedTarget` in both). It is held back
  while the learned burn is under the resting burn, which is food left out of
  the diary, not a slow body, and one already learned from such days is
  dropped for the formula's (`capStateToKeep`).
  A save that did not touch the goal, Settings' Recalculate and the
  activity level among them, no longer turns a passed goal round into the
  opposite plan (`buildKeptGoalPayload`): it saves maintenance.
- **`targetProtein` under an adaptive target.** Still the stored bodyweight
  figure. STATUS 2026-08-12 — owner-decided: LEAVE, deliberately. Re-decide
  only if adaptive starts moving targets down materially. It agrees with the adaptive split except when the learned target
  moves DOWN far enough to trigger the protein cap — narrower than the calorie
  gap, and not worth half-mirroring the macro splitter into `functions/`.

## Method notes that paid off

Recorded because they generalise beyond nutrition.

- **Check reachability against the CONTROL, not the schema.** The weekly-pace
  picker offers 0.25 / 0.5 / 0.75 kg/wk; the sanitizer accepts ±2.0. A sweep
  that used the schema bound put 70% of its "affected users" at a rate nobody
  can select, and because the effect worsens with deficit depth, that slice
  was also the worst-affected — inflating every headline. One grep of the
  control settles it. (`fuelTierReachability.test.ts` carries the corrected
  figures and a note recording the error.)
- **Pin the WIRING separately from the logic.** Three times in this arc a
  fix's logic was well covered while its call site was not, so mutating the
  call site left every test green. Source-level pins are an acceptable trade
  when the caller is a closure inside a page component that would need the
  whole dashboard mounted to reach.
- **`npm run build` catches what vitest does not.** Two type errors this
  session, including an inline prop shape that had silently omitted every
  field added to `TDEEResult` since it was written. `tsc -b` is the gate;
  `npx tsc --noEmit` is not equivalent.
- **A comment claiming an invariant is not the invariant.** NUTR-M3 left a
  comment in `tdee.ts` asserting the stored split reconciled to
  `targetCalories`. It did not, in exactly the case it was written about.
  When prose names a guarantee, assert it in a test or delete the prose.

## Open verification (operator, not agent)

#1961 touched `functions/`. The deploy ran and its log names
`weeklyPerformanceRollup` and `dailyPerformanceRefresh` as updated, but per
the standing dedup gotcha the conclusive proof is the deployed source. The
row in `docs/qa/pre-launch-backlog.md` ("Adherence scored against the learned calorie target")
carries the Console spot-check and the two production checks.
