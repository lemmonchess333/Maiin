# Inside a lifting session and between sessions: findings (30 November 2026)

Research only. No tracked file was edited, nothing was committed, no branch
was switched. Run against the working tree at 1b5f079. Line numbers are at
that commit.

Harnesses are in `harnesses/session/` beside this file, as `.ts.txt`
(`checks.ts.txt` is the first audit's plan builder, copied unchanged). Their printed outputs were not kept. To run one again, copy it back under
`src/__scratch__/session/` without the `.txt` (with `checks.ts`) and run
`npx vitest run src/__scratch__/session/<file> --reporter=verbose --silent=false`.

Not re-reported: everything in `docs/training-engine-2026-11/` (lifting E1 to
E11, plan-changes F1 to F9, the evidence items), the three open fixes
(weights under the bar or at 0 kg from two misses, Ease back in, race week
and swaps; a lift-days change halving weights; a moved race date), and a
mistyped weight. Warm-ups on light dumbbell isolations are already an open
item in `docs/training-engine-2026-10/decisions.md:1378` and are not
re-reported (counted under "Swept clean" for scale only).

Severity: **A** wrong data, or a load that could hurt; **B** a wrong or
confusing prescription; **C** an improvement.

## What was swept

| Harness                            | What it drove                                                                                                                                                                                                                                  | Size                                                                                                                                    |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `rows.test.ts`                     | `startingSetRows` after a heavier set last time, under ease back in (10%, 20%), race week, Easier today, a lighter week and two misses; `swappedForToday` with the replacement's history, synthetic and from a real plan                       | 2 last-time shapes x 6 sessions; 9 swaps                                                                                                |
| `warmups.test.ts`                  | `warmupRamp` and `platesInKit` on every grid weight, kg and lb, small plates on and off, 5 kits, 4 rep counts; then `buildInitialSetLogs` against `warmupSetCounts` on real plans                                                              | every grid weight to 300 kg (barbell), 250 (machine), 60 (others), x 4 rep counts; 6,048 sessions from 1,728 setups                     |
| `kit.test.ts`                      | `exerciseAddedToday` (session Add) and `withRoleNumbers` (Train Add, client and server shape) for every loaded catalogue lift, with and without history; `represcribeWorkouts` (block focus change) and `withLastLoads` (Add lifting) on plans | 2 units x 18 setups x 112 loaded lifts, each with no history and 75 last sessions; 448 Train Adds; 432 focus changes; 648 carried plans |
| `kitchange.test.ts`                | `applyEquipmentFilterToWorkouts`, full gym to home gym and minimal, on plans with loads grown 0 to 20 kg; the lb display typed back against `sameWeight`                                                                                       | 1,008 kit changes; 145 + 143 weights                                                                                                    |
| `timing.test.ts`                   | `expressChoices` / `buildExpressSession` labels against `estimateSessionMinutes`; Easier today's estimate                                                                                                                                      | 1,512 plans' days                                                                                                                       |
| `added.test.ts`                    | an exercise added with a last session at the role's own reps                                                                                                                                                                                   | 90 cases                                                                                                                                |
| `easier.test.ts`                   | `buildEasierSession` weights against the kit and the bar                                                                                                                                                                                       | 6,024 loaded lifts                                                                                                                      |
| `records.test.ts`, `names.test.ts` | `sessionRecords` / `checkSetPR` / `bestSetPerExercise` on weighted bodyweight lifts, drop sets, back-offs, singles; plan exercise names against the catalogue's                                                                                | 30,354 plan slots from 1,500 setups                                                                                                     |

No harness threw.

## Findings, most serious first

### S1 (A, reproduced). A heavier set last time keeps its weight through every deliberately lighter session, after a warm-up built for the lighter weight

- **Repro** (`rows.test.ts`, first test): strength, intermediate, 3 days. Squat
  4 x 5 at 92.5 kg. Last time 102.5 x 5 (a top set) then 92.5 x 5 x 3. The
  plan steps to 95. Next session, by what the plan asks:

  | Session                                            | Plan                | Rows the session sets out                         |
  | -------------------------------------------------- | ------------------- | ------------------------------------------------- |
  | normal                                             | 95 x 5, 4 sets      | w20, w47.5, w67.5, w80, **102.5 x 5**, 95, 95, 95 |
  | Ease back in 20%                                   | 75 x 5, 3 sets      | w20, w37.5, w52.5, w65, **102.5 x 5**, 75, 75     |
  | Ease back in 10%                                   | 85 x 5, 3 sets      | w20 ... w72.5, **102.5 x 5**, 85, 85              |
  | race week                                          | 47.5 x 5, 2 sets    | w25, w32.5, w40, **102.5 x 5**, 47.5              |
  | Easier today                                       | 80 x 5, 3 sets      | w20 ... w67.5, **102.5 x 5**, 80, 80              |
  | lighter week                                       | 95 x 5, 2 sets      | w20 ... w80, **102.5 x 5**, 95                    |
  | two misses (95 x 3 tried first, then 92.5 x 3 x 3) | lowered to 82.5 x 5 | w20 ... w70, **95 x 3**, 82.5, 82.5, 82.5         |

  After a break and Ease back in at 20%, the first working set is 37% over
  the eased plan and as heavy as the heaviest set before the break, straight after
  a ramp that tops out at 65 kg (63% of it). In race week the one squat set
  that is not halved is the heaviest set of the block, days before the race.
  After two misses, the row the person failed starts again at the failed
  weight and its failed reps.

- **How often:** every session after one where any working set was heavier
  than the weight most sets were lifted at (a top set, or the next weight
  tried on one set), whenever the session is eased, raced, easier, lowered
  or lighter. The simulator's lifter lifts every set at one weight, so it
  never meets this; real logging frequency is unknown.
- **Expected:** a lighter session lightens every row. A row last lifted above
  the followed weight starts from the plan whenever the plan is below what
  it followed (`lowered`, a stash in `preDeloadWeight`, an easier or race
  session), and the ramp is built for the heaviest row it precedes.
- **Cause:** `startingSetRows` (`src/features/program/setStartValues.ts:50`)
  starts a row from the plan only when last time's set was at the followed
  weight; any other row takes last time's weight and reps, whatever the plan
  now asks. The ramp is built from `plan.weight` (`warmupRamp.ts`,
  `buildInitialSetLogs`) and `startingSetRows` keeps warm-ups as built
  (`setStartValues.ts:42`). Contradiction: Train shows 75 kg; the session's
  first row says 102.5.
- **Lock:** Lift4 says "each set row starts from what that set did last
  time, so top sets, back-offs and lighter last sets stay as lifted". Ease
  back in (Lift4 (11)), race week (Lift4 (10)), Easier today and two misses
  (Lift4 (7)) each lower the plan; no lock says what a row lifted above the
  plan does when the plan is lowered. Open item F23
  (`decisions.md:1342`) is the lighter-row side only.

### S2 (A, reproduced). Swap for today takes the replacement's last weight at the slot's reps, unscaled

- **Repro** (`rows.test.ts`, third test, a real plan: hypertrophy,
  intermediate, 4 days, full gym). In a session, swap an accessory slot for
  the plan's own main lift, last done at the main's prescription:

  | Slot                               | Swapped for (last time)        | Today                |
  | ---------------------------------- | ------------------------------ | -------------------- |
  | Romanian Deadlift 3 x 8-12 at 67.5 | Deadlift (3 x 5 at 105)        | 3 x 8 at **105 kg**  |
  | Seated Leg Curl 3 x 10-15 at 27.5  | Deadlift (3 x 5 at 105)        | 3 x 10 at **105 kg** |
  | Hack Squat 3 x 8-12 at 80          | Barbell Squat (4 x 6 at 90)    | 3 x 8 at 90 kg       |
  | Standing Calf Raise 3 x 12-20      | Barbell Squat (4 x 6 at 90)    | 3 x 12 at **90 kg**  |
  | Lateral Raise 3 x 12-20 at 10      | Overhead Press (4 x 6 at 37.5) | 3 x 12 at 37.5 kg    |

  Synthetic (first harness): squat slot 4 x 12, swapped for a front squat
  last done 90 x 3: today 4 x 12 at 90 kg. A leg press last done 200 x 5
  into a 15-rep slot: 4 x 15 at 200 kg.

- **How often:** every Swap for today to an exercise the person has a last
  session of, at different reps. The picker is the whole catalogue
  (`ExercisePicker`, `WorkoutSession.tsx:3880`), so any slot can take any
  lift.
- **Expected:** the last weight moved to the slot's reps, as both other
  ways in already do: session Add and Train's Add (`addedLiftWeight` via
  `scaleLoadForReps`), and a kit or injury swap (`represcribeSwapped`). With
  no history, the same swap starts the deadlift by the planned lift's ratio.
  Three answers to one question on one screen.
- **Cause:** `WorkoutSession.tsx:2056` passes `followedWeight(last)` as
  `lastWeight`; `swappedForToday` (`sessionSwap.ts:57`) uses it as the
  weight with the slot's reps. `startingSetRows` then starts every row at
  it, since last time's sets were at that weight. The set validator does not
  ask: the weight is the plan's own.
- **Lock:** Lift5 (c) keeps the slot's sets and reps for Swap for today. It
  says nothing about the load; moving the load to those reps is Lift5's own
  rule for Replace and Add.

### S3 (B, reproduced). "30 min" and "45 min" express sessions are estimated by the app at 37 to 77 minutes

- **Repro** (`timing.test.ts`): full gym, beginner, Get stronger, 2 days,
  60 minutes, Squat Focus day. Full ~59 min. The chooser offers
  "30 min · 1 accessory trimmed"; the same session's estimate is ~51 min.
- **How often:** every express option offered in 1,512 plans' days:

  | Option   | Offered on               | App's estimate of it |
  | -------- | ------------------------ | -------------------- |
  | "30 min" | 147 days of 45-min plans | 37 to 44, median 43  |
  | "30 min" | 378 of 60-min plans      | 39 to 58, median 47  |
  | "30 min" | 378 of 75-min plans      | 39 to 58, median 47  |
  | "45 min" | 277 of 75-min plans      | 58 to 77, median 65  |

  903 of 903 "30 min" options are over 36 minutes, and 277 of 277 "45 min"
  options over 54. In 111 the option saves 2 minutes or less ("30 min" on a
  45-minute day estimated at 44; "45 min" on a 76-minute day at 74).

- **Expected:** the label says the trimmed session's estimate, or the trim
  meets its label by the estimator the plan is fitted with. The "Usual
  session" row already does this (`buildTimeBudgetSession`, labelled
  "~N min").
- **Cause:** `buildExpressSession` trims to the budget at 2.5 minutes a
  working set (`expressSession.ts:250`), and `ExpressSessionSheet.tsx:124`
  labels it with the budget, not `plan.estimatedMinutes`. The comment at
  `expressSession.ts:236-248` calls the seam deliberate "and the label
  tells the truth"; the label shown is the budget, so it does not.
- **Lock:** none found (no row for PROGRAM-FLEX-01 or express in the plan
  file or decisions.md). The comment marks the trim policy as a product
  decision still to make.

### S4 (B, reproduced). An exercise added with a last session starts 11 to 14% lighter than last time at the same reps

- **Repro** (`added.test.ts`): Get stronger, beginner. Squat last done
  3 x 5 at 100 kg. Add exercise > Barbell Squat, in a session or on Train:
  3 x 5 at **87.5 kg**. Bench 70 x 5 comes in at 62.5; deadlift 140 x 5 at
  122.5; lat pulldown 55 x 5 at 47.5.
- **How often:** 78 of 90 (3 goals x 3 levels x 10 lifts), every role whose
  reps are under 10.
- **Expected:** at the reps it was last done at, the weight it was done at
  (Lift4: the plan follows the person; TrainWk1 step 6 carries the last
  weight).
- **Cause:** `addedLiftWeight` moves the last weight to 10 reps first
  (`ADDED_LIFT_REPS`, `carriedLoads.ts:95`, `:122`), then `withRoleNumbers`
  moves it to the role's reps with `scaleLoadForReps`, which never adds load
  (`represcribe.ts:98`), so the trip down to 10 is never undone.
  `addedLiftWeightFromSets` (`carriedLoads.ts:149`) does the same for a lift
  added before last time was read.
- **Lock:** the owner's call of 29 November 2026 (in `carriedLoads.ts`) makes
  both Adds give one weight; it does not ask for the detour through 10 reps.

### S5 (B, reproduced). Records are keyed by exercise name, and three injury swaps write a name the catalogue does not use

- **Repro** (`names.test.ts`, `records.test.ts`): full gym, beginner, Get
  stronger, 2 days, lower back. Overhead Press is swapped to
  `db-shoulder-press` named "Seated DB Press"; a home-gym plan, the picker
  and Add name the same lift "Dumbbell Shoulder Press". Three sessions at
  20 kg x 10 as one name, three at 12.5 kg x 10 as the other, then
  15 kg x 10 as the second: "15 kg × 10 is a new best (was 12.5 kg × 10)".
  Bests lists two rows for one lift.
- **How often:** 1,440 of 30,354 plan slots (525 "Seated DB Press", 465
  "Chest-Supported DB Row", 450 "Incline DB Press"), all from injury
  substitutions.
- **Expected:** one lift, one name, one record (App1 Q15: one record book).
- **Cause:** `injurySubstitutions.ts:279`, `:294` to `:340`, `:747`, `:759`,
  `:780`, `:792` write their own display names; variationBank's note (11b)
  fixed the same drift in the bank only. Records, session counts, volume
  bests, Bests and the exercise page key by `name` (`WorkoutSession.tsx:1702`,
  `liftCompletion.ts:138`, `prTracking.ts`, `liftRecords.ts`).
- **Lock:** 11b (one exercise record) intended the catalogue's name.

### S6 (B, reproduced). For lb lifters, Add exercise rounds to 2.5 kg, off the lb kit, on Train and in a session

- **Repro** (`kit.test.ts`): lb, beginner, Build muscle. Add Lateral Raise:
  2 x 12 at 11.02 lb (shown "11 lb"; the rack has 10 and 12). Calf raise
  33.07 lb, cable crunch 55.12 lb, cable woodchopper 16.53 lb. With history,
  a lateral raise last done 5 lb x 10 comes back at 5.51 lb x 12, heavier at
  more reps. A barbell lift added with no history starts at 44.09 lb, under
  the 45 lb bar.
- **How often:** no history: 54 of 2,016 lb adds (18 setups x 112 loaded
  lifts: 24 machine, 24 cable, 6 dumbbell) plus 189 barbell adds at
  44.09 lb; with history (each lift's last session at 25 kit weights x 5, 8
  and 10 reps, 151,200 lb cases): 1,800 each for machines, cables and
  kettlebells and 450 for dumbbells. Train's Add on a plan: 38 of 224 lb
  adds off the kit.
- **Expected:** Lift18 call 3, "the engine rounds to the lifter's own kit".
- **Cause:** `withRoleNumbers` calls `represcribeWorkouts(workouts, goal,
experience)` with no unit (`represcribe.ts:238`), so `scaleLoadForReps`
  rounds to 2.5 kg (`represcribe.ts:102`). The server's copy does the same
  (`functions/lib/represcribe.js:322`), and its result is what Train stores.
  `addedExerciseWeight` floors a barbell at `BAR_KG`, 20 kg, not the lb bar
  (`startingLoads.ts:359`).
- **Lock:** Lift18 (covers it; this is a miss against it).

### S7 (B, reproduced). Moving a load to new reps, a kit swap and a warm-up ignore the dumbbell rack and the kettlebell sizes

- **Repro:** kg, full gym to home gym (`kitchange.test.ts`): Bench Press
  22.5 kg becomes Dumbbell Bench at 7.5 kg (the rack has 7 and 8). A
  training block's focus change (`kit.test.ts`): lateral raise 8 kg x 8 to
  7.5 kg x 12; db curl 2 kg x 8 to 2.5 kg x 10 (heavier, and off the rack).
  Add lifting's carried loads: db bench last x 5 to 7.5 kg x 6. Add exercise
  with history: kettlebell swing 8 kg to a "7.5 kg" bell, 4 kg to "2.5 kg".
  Warm-ups (`warmups.test.ts`): a 5 kg curl gets a 2.5 kg warm-up, a 10 kg
  dumbbell lift 5 and 7.5; kettlebell warm-ups of 2.5, 5, 7.5 kg, and in lb
  5-lb steps no bell comes in.
- **How often:** 312 swapped lifts across 1,008 kit changes; 121 lifts across 432
  focus changes; 222 across 648 Add lifting plans; 5,252 kg dumbbell and 1,440
  kettlebell cases of 151,200 in the kg Add sweep; 3,330 dumbbell warm-up rows across the
  3,024 kg sessions swept (no kettlebell warm-up turned up in the plans swept; its cases come
  from Add and swaps). Dumbbells under 10 kg and kettlebells only.
- **Expected:** every weight on the lift's own kit, as a first weight is
  (F1, lemmonchess333/Maiin#2610: "a 7.5 kg start is one nobody can pick
  up", `startingLoads.ts:316-327`).
- **Cause:** a single 2.5 kg (or 5 lb) step in `scaleLoadForReps`
  (`represcribe.ts:89-103`, also `functions/lib/represcribe.js:232`),
  `rescaleForSwap` (`variationBank.ts:553`) and the ramp's `roundToKit`
  (`warmupRamp.ts:77-80`), none of which reads `loadGridFor`.
- **Lock:** Lift4 (6) ("every weight the plan names is one the person can
  pick up"); F1's correction fixed first weights only.

### S8 (B, reproduced; check against the open bar-floor fix). Carried loads put a barbell under the bar

- **Repro** (`kit.test.ts`): bench last done at the empty bar, 20 kg x 5.
  Add exercise > Bench Press: 3 x 5 at 17.5 kg (S4's detour). Add lifting
  (`withLastLoads`) from 20 kg x 5 to an 8-rep slot: 17.5 kg. In lb, 45 lb
  to 40 lb.
- **How often:** only lifts last done near the bar: 18 + 18 of the Add
  lifting sweep, 576 + 576 of the Add sweep.
- **Cause:** `lastLoadFor` (`carriedLoads.ts:45-63`) and `withLastLoads` have
  no bar floor; `noneUnderTheBar` runs only when the generator builds a lift
  with no history. The open fix names two misses, Ease back in, race week
  and swaps; if it does not reach `carriedLoads.ts`, this remains.
- **Lock:** Pgm8 L15 (new plans start at the bar or over it).

### S9 (B, reproduced). A weighted bodyweight lift's "new best" is judged on the added load alone

- **Repro** (`records.test.ts`): pull-ups, three sessions at +5 kg x 10,
  then +10 kg x 3: "10 kg × 3 is a new best (was 5 kg × 10)". For an 80 kg
  lifter that is 90 x 3 (Epley 99) after 85 x 10 (113). The belt step the
  plan itself makes, +2.5 x 12 to +5 x 8, is also "a new best" (107.7
  against 115.5). Bests then shows +10 kg x 3 as the record.
- **How often:** every belt step on a weighted bodyweight lift (Pgm8 L6),
  and any heavier, lower-rep set.
- **Expected:** the load the person moves (body weight plus belt) scored, or
  no estimated-max best on a bodyweight lift.
- **Cause:** `checkSetPR` runs on `set.weight`, the belt
  (`WorkoutSession.tsx:1748`); `liftRecords.ts:97-109` scores a loaded
  bodyweight set by Epley on the belt, to match it.
- **Lock:** App1 Q15 (one record book) asks Bests and the screen to agree,
  which they do; neither it nor decisions L6 says how a belt set is scored.

### S10 (C, reproduced). An lb weight typed back as shown is not "the same weight"

- **Repro** (`kitchange.test.ts`): a kg-grid plan weight after a switch to lb,
  21.25 kg, shows "46.8 lb"; typed back it is 21.2281 kg. Planned 3 x 5, did
  4, 4, 4 at the shown weight: **hold**, where the same sets at the plan's
  own kg are a **miss**. The engine's own off-kit lb weights from S6 do the
  same (5 kg shows "11 lb", typed back 4.9895).
- **How often:** 81 of 145 kg-grid weights from 20 to 200 kg; 0 of 143
  lb-kit weights. Only when the person edits the weight field.
- **Cause:** `SAME_WEIGHT_KG = 0.01` (`sessionSets.ts:41`) is tighter than
  `loadIn`'s lb rounding to a tenth (0.0227 kg).
- **Lock:** Lift18 accepts an off-kit weight showing "as it is"; not this.

### S11 (C, reproduced). The time estimate counts kg warm-ups for an lb lifter

- `warmupSetCounts` and `warmupTargets` call `warmupRamp` with no unit
  (`warmupRamp.ts:243`, `:272-284`), so they read a 20 kg bar where the
  session builds on a 45 lb one: 822 lifts in the lb half of 6,048 sessions
  are priced with one more warm-up than the session gives them (438 priced
  2 for 1, 256 priced 3 for 2, 128 priced 1 for 0). A 45 lb bar lift also
  claims its muscle's ramp while getting none.

### S12 (C, reproduced). A heavier single than ever before is not a best

- `records.test.ts`: squat 100 x 5 three times, then 110 x 1: "First time
  at 1 rep. Your best stays 100 kg × 5." Epley puts 100 x 5 at 116.7
  (`analytics.ts:39-43`). The heaviest weight a person has lifted gets no
  moment. Reference apps (Hevy, Strong) keep "heaviest weight" as its own
  record. Design question, no lock.

### S13 (C, read only)

- **Small plates turned off mid-plan** leaves 1.25-kg-step weights (61.25 kg)
  the kit cannot load until the next step or lowering; the
  `setProgramSettings` reducer writes the setting alone
  (`functions/lib/programCommands.js:2447-2463`). The plate line then says
  "1.25 kg short". Lift18 accepts the same for a unit switch.
- **A swapped-in lift's warm-ups** are built as if it were the day's first
  lift for its muscle (`buildInitialSetLogs([exercise])`,
  `WorkoutSession.tsx:2073`), so an accessory swapped mid-session gets a full
  ramp the session priced nowhere.

## Swept clean

- **Barbell warm-ups and plates:** every warm-up on every barbell grid weight
  from the bar to 300 kg (kg, lb, small plates on and off, 3 to 12 reps) is
  loadable with the plate set, strictly ascending, under the working weight
  and on or over the bar. Every barbell working weight from the bar up is
  loadable (`platesInKit` remainder 0). Machine and cable warm-ups sit on
  the stack.
- **Rows when the last session was at one weight:** the plan's step, its
  lowering, a lighter week, Easier today, ease back in and race week all
  reach every row (`rows.test.ts`, "next weight tried on the last set" and
  the plain cases); the next weight tried on the last set starts there next
  time and matches the step.
- **Easier today and a lighter week never lower the plan** (read only,
  `sessionCompletion.ts:271-285`). Easier today's weights are on the kit and
  never under the bar: 0 of 6,024 loaded lifts off the kit or under the bar,
  kg and lb (`easier.test.ts`). Easier today is never estimated longer than
  the full session (0 of 1,512 days, `timing.test.ts`).
- **Slots:** a skipped exercise is saved with an empty set list, so a
  session's slots stay lined up for `lastSetsBySlot` (`liftCompletion.ts`).
- **Express and the time budget** never drop a main lift or cut the first
  exercise's sets (read only, `expressSession.ts`, `liftTimeBudget.ts`).
- **Drop sets, back-offs and lighter sets** made no "best" in the cases
  tried (`records.test.ts`: a 40 x 20 drop set, a 50 x 22 back-off, a
  40 x 12 set under the plan); each makes a quiet bucket-first line only.
- Known and not re-reported: warm-ups on light dumbbell isolations
  (`decisions.md:1378`). For scale, 4,018 isolation lifts across the 6,048
  sessions get a ramp (cable crunch and calf raises two sets each).
