# Lifting engine: sweep findings (30 November 2026)

Research only. No tracked file was edited and nothing was committed. The
harness is in [`harnesses/lift/`](harnesses/lift/). Its outputs (the table's
last column) were not kept; each harness writes them again. Everything marked "reproduced" was run against the working tree
on 30 November 2026; "read only" means the code was read and not run.

Severity: **A** wrong data or a number that could hurt, **B** a wrong or
confusing prescription, **C** an improvement.

## 1. What was run

| Sweep                       | Size                                                         | What it varied                                                                                                                                                             | Harness                                                                        | Output                          |
| --------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| Setup                       | 53,625 plans                                                 | 5 goals × 5 day counts (2 to 6) × 13 kit answers × 3 levels × 11 injury sets × 5 lengths (none, 30, 45, 60, 75)                                                            | `setupSweep.test.ts`                                                           | `sweep-structural.json`, `.tsv` |
| Starting loads              | 8,640 plans                                                  | level, bodyweight, sex, kg / lb / st, small plates                                                                                                                         | `loadSweep.test.ts`                                                            | `sweep-loads.json`              |
| Hybrids                     | 62,650 plans                                                 | starter, rolling, free and race run plans × race dates × run days × leg trim × 7 sets of picked days                                                                       | `hybridSweep.test.ts`                                                          | `sweep-hybrid.json`, `.tsv`     |
| Seasons, random             | 1,500 seasons × 16 weeks                                     | random setup, attendance, effort, breaks, away, ease back, skips, easier today, lighter weeks, other-day lifts, extra sessions, 5 start dates (one over the year boundary) | `seasonSweep.test.ts`                                                          | `season-sweep-0.json`, `.tsv`   |
| Seasons, clean              | 1,800 seasons × 26 weeks, run on each of three lifter models | 5 goals × 5 day counts × 3 kits × 3 levels × 4 lengths × 2 sexes, 95% attendance                                                                                           | `coachingSweep.test.ts` (`HARSH=1`, `PICKS=1`)                                 | `coaching-sweep*.tsv`           |
| Finish rules                | direct walks of `applySessionSets`                           | sets made, missed, typed wrong                                                                                                                                             | `finish.test.ts`                                                               | printed                         |
| Answers that change nothing | 120 to 360 pairs each                                        | one answer changed, the rest held                                                                                                                                          | `answers.test.ts`, `answers2.test.ts`, `levelUp.test.ts`, `runnerLegs.test.ts` | printed                         |

No sweep threw. Rerun any of them with
`npx vitest run src/__scratch__/lift/<file> --reporter=verbose --silent=false`
once the harness is copied there (see the README);
`python3 harnesses/lift/analyse_coaching.py.txt <coaching tsv>` tabulates a coaching sweep.

## 2. Errors

### E1. A loaded lift is lowered to 0 kg (A, reproduced)

- **Repro:** female beginner, home gym or minimal, Build muscle, 5 days.
  Tricep kickback starts at 1 kg. Miss it twice (two sessions under the
  bottom of the range) and the plan reads "0 kg × 10–15". In lb, reverse
  flyes 3 lb goes to 0 lb.
- **How often:** 42 of 1,800 clean seasons, all female beginners at home or
  minimal: about 21% of those seasons.
- **Expected:** the lightest weight the kit has, and reps coming down instead.
- **Cause:** `countMiss` (`programEngine.ts:2913`) calls `loweredLoad`, which
  is `lighterBy` (`loadSteps.ts:330`): `min(nearest(w × 0.9), below(w))`. On
  the grid's lightest weight `below` answers 0, and `countMiss` has no
  `> 0` guard. `easedBack` and `raceWeekSession` do guard it.
- **Lock:** none covers it. Pgm8 L15 fixed below-bar at build only.

### E2. A typed weight is believed whatever it is (A, reproduced)

**Not a user path (checked 30 November 2026):** this calls the engine
directly. In the app every set passes `validateSet` first (Lift16): over
500 kg is refused, and more than twice the plan or 25% past the best asks
before it counts, in a session, an edited set and Correct workout.

- **Repro:** squat planned at 60 kg, sets logged as 600 kg (one extra zero),
  all reps made. Next session's plan: 602.5 kg.
- **Expected:** a weight many times the plan's is asked about before it is
  kept, or is left out of the step.
- **Cause:** `applySessionSets` (`programEngine.ts:2973`) follows the weight
  lifted with no ceiling against the plan (Lift4 (6): "the plan follows the
  person"). The 15% rule stops an automatic step, not a logged one.
- **Lock:** Lift4 says follow the person; it says nothing about a typo. See
  §4.

### E3. A barbell lift goes under the empty bar (B, reproduced)

Three paths lower a barbell weight with no bar floor:

| Path                    | Where                                         | Example                                                              |
| ----------------------- | --------------------------------------------- | -------------------------------------------------------------------- |
| Two misses, 10% lighter | `countMiss`, `programEngine.ts:2913–2946`     | overhead press 20 kg, [8,6,5] then [7,5,4] → 17.5 kg (45 lb → 40 lb) |
| Ease back in            | `easedBack`, `programEngine.ts:3766`, `:3780` | trap bar 32.5 → 15 kg                                                |
| Race week, half weight  | `raceWeekSession`, `programEngine.ts:3688`    | squat 35 → 17.5 kg; squat 25 → 12.5 kg                               |

- **How often:** clean cohort, 121 of 1,800 seasons, which is 20% of
  full-gym seasons (barbell curl 36, overhead press 35, barbell row 27,
  bench 21, every one at 17.5 kg). Random cohort, 68 of 1,500 seasons kg and
  19 lb; by path: misses 27 kg + 8 lb, ease back 72 + 11, race week 28 + 5.
- **Expected:** the bar is the floor; under it the lift swaps to the
  dumbbell form, or holds the bar and takes reps off.
- **Lock:** Pgm8 L15 (F10) fixed the plan as built: "`below-bar` is gone from
  every persona" (decisions.md L11's Built note). It did not reach these
  three paths.

### E4. Eng1 call 5's direct lifts are the first thing cut (B, reproduced)

Call 5 adds a direct lift for the muscles a plan would otherwise train only
indirectly. Lift21 then cuts later-pass lifts first when a day runs over.
Full gym, no injuries, plans with **no direct lift** for a muscle, of 15 per
cell (5 goals × 3 levels):

| Days / minutes        | Triceps | Side delts | Calves | Abs | Biceps |
| --------------------- | ------- | ---------- | ------ | --- | ------ |
| 2 / 60                | 15      | 15         | 12     | 10  | 8      |
| 3 / 60                | 15      | 12         | 0      | 0   | 0      |
| 4 / 60                | 10      | 0          | 0      | 0   | 0      |
| 2 / 75 and 3 / 75     | 10      | 0          | 0      | 0   | 0      |
| 4 / 75, 5 / 45 and up | 0       | 0          | 0      | 0   | 0      |

- In the same plans calves and abs can hold two lifts each: advanced Build
  muscle, 3 days, 75 minutes has cable crunch twice, calf raise twice and no
  triceps lift.
- **Expected:** one direct lift per muscle before a second for any.
- **Cause:** `sizeSessionsToTime` (`sessionFit.ts:336–364`) cuts by
  `keepRank`, and `frequencyAdditions` (`weeklyFrequency.ts`) carry the
  highest ranks, so they go before a template's own second calf or ab lift.
- **Lock:** Lift21 / ADR-0013: time sizes a day. See §4.

### E5. Home-gym beginner rows three days a week (B, reproduced)

- **Repro:** beginner, home gym, 3 days: dumbbell row on all three days, and
  dumbbell RDL as the main lift twice. 736 plans carry one lift three times
  a week; the app's own cap is two (`MAX_WEEKLY_LIFT_EXPOSURES`,
  `overlapModel.ts:214`). The hinge cap is broken in 7,840 plans (for
  example a knee limitation at home: dumbbell RDL and nordic curl on one
  day).
- **Cause:** the kit picker is `pool.find(underCap) ?? pool[0]`
  (`matchTemplate.ts:532–535`) and the level gate (`offerableTo`,
  `experienceModel.ts:108`) ranks above the cap. A beginner with dumbbells
  has one offerable row, since chest-supported dumbbell row is marked
  `complexity: "technical"` (`variationBank.ts`, horizontal_pull), though
  the PPL builder gives that same lift to beginners.
- **Lock:** none. Two code paths disagree on whether a beginner may do it.

### E6. Hard bodyweight lifts at high reps, or needing kit not owned (B, reproduced)

| Lift                  | Prescribed           | Who                                                                | Plans                      |
| --------------------- | -------------------- | ------------------------------------------------------------------ | -------------------------- |
| Nordic hamstring curl | 3 × 10–15            | beginners too, and as the knee-limitation substitute for leg press | 4,130 home + 4,130 minimal |
| Tricep dips           | as a bodyweight lift | home and minimal, which have no dip station                        | 240 each                   |
| Pull-ups              | 3–4 × 8–12           | intermediate and advanced                                          |                            |
| Inverted row          | 3 × 8–12             | beginners                                                          |                            |
| Hanging leg raise     | 3 × 12–15            |                                                                    |                            |

- `roleTable.ts:196–201` calls these "the bodyweight lifts most people can't
  do 8 of". `noEquipment.ts:84` says a nordic curl needs "a partner or a
  strap to hold the ankles". The substitution is at
  `injurySubstitutions.ts:579` and `:663`.
- **Expected:** low reps for the hard ones, and no lift whose kit the person
  did not say they have.
- **Lock:** Lift4 (11) sets a rep floor for easy bodyweight lifts; the hard
  ones "keep the table's numbers", and for a supporting lift the table's
  numbers are 8–12 or 10–15.

### E7. Reps do not follow the person as weight does (B, reproduced)

- **Repro:** pull-ups at 8, a person who does 5 a set. Eight sessions, every
  one a miss; the target goes 8 → 7 → 6 → 5 → 4, one rep per two misses.
  It takes six sessions to reach what they did on day one.
- **Expected:** the target takes the reps done, as a logged weight is taken.
- **Cause:** `countMiss` takes one rep off per two misses for a bodyweight
  lift (floor 4), where a weighted lift follows the weight lifted at once.

### E8. No equipment and a sore wrist: no pressing, days of 15 minutes (B, reproduced)

- **Repro:** no equipment, wrist limitation, 4 days, 60 minutes. The two
  upper days are plank and superman hold only, estimated at 15 and 23
  minutes, with no note saying why.
- **How often:** 1,125 of the 3,750 injury plans per no-equipment answer
  have no press at all.
- No equipment without a pull-up bar has no pulling in 375 of 375 plans;
  that one is decided and has a note.

### E9. The 30-minute, 2-day plan (B, reproduced)

Day 1 is squat, bench and deadlift twice, with no pull. Across the week:
push 6 sets, pull 3, lats once. D-LIFT-3 / Lift6's pull ≥ 0.7 × push is held
only from 45 minutes, as `sessionSizing.test.ts` counts it.

### E10. A session over its length (C, reproduced)

16 of 53,625 plans at setup (strength, 6 days, home or minimal, beginner,
knee, 30 minutes: estimated 32 of 30). In seasons, 10 of 1,500 and 37 of
1,800 (79 of 75, 48 of 45). All are past `FIT_TOLERANCE` (5%,
`sessionFit.ts:146`).

### E11. The injury swap's reason is the substitute's, not the injury's (C, reproduced)

- "Swapped from Barbell Squat (lower_back): … less compressive shear at the
  knee." "Swapped from Overhead Press (lower_back): Neutral grip keeps the
  wrist aligned." "Swapped from Hack Squat (knee)" shown to someone with a
  home gym, who was never going to be given a hack squat.
- Lower back, full gym, intermediate: front squat is swapped to a bodyweight
  glute bridge on a day whose main lift is a hip thrust, so the day has no
  quad work, with leg press available and not chosen.

## 3. The decision tree's design

### Answers that change nothing

| Answer changed                                    | Plans identical                                      | Note                                                                        |
| ------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| Build muscle ↔ Lose fat                           | 120 of 120                                           | `roleTable.ts:78` sends fat_loss to the hypertrophy row                     |
| Get stronger ↔ Support my running                 | 120 of 120, and 32 of 32 beside a half-marathon plan | same row; same leg sets in 24 of 24 cells beside 3 runs a week              |
| Home gym ↔ Minimal, same pull-up bar answer       | 30 of 30                                             |                                                                             |
| Leg trim yes ↔ no, week 1                         | 32 of 32                                             | the trim arrives later in the block                                         |
| Intermediate ↔ Advanced                           | same lifts, sets and reps in 20 of 40                |                                                                             |
| Level raised in settings, intermediate → advanced | no sets offer in 120 of 120                          | Eng1 call 6 offers nothing                                                  |
| Level raised, beginner → intermediate             | offer in 57 of 120                                   | 0 of 30 at 30 minutes, 17 at 45, 28 at 60, 12 at 75; the lifts never change |

A person who levels up in settings keeps a beginner's lifts: the plan
differs from a fresh plan at the new level in 287 of 360 cells, and holds
fewer sets than the fresh one in 139. No offered update ran a day over.

### Two code paths that answer one question differently

- **What a goal means.** `GOAL_PROFILES` (`programEngine.ts:157`, `:208`)
  says a runner lifts 4–6 reps at 0.85 × volume and fat loss lifts "as
  general". The role table, which is what ships, gives the runner the
  strength row at full volume and fat loss the size row. The runner's lower
  volume is written down and not delivered.
- **Whether a beginner may do a chest-supported dumbbell row** (E5).
- **Whether a hard bodyweight lift takes low reps** (E6): yes as a main
  lift, no as a supporting one.
- **Whether a weight may go under the bar** (E3): no at build, yes at
  Finish, ease back and race week.

### Silent caps and substitutions

- A direct lift call 5 added is cut for time with nothing said (E4).
- The twice-a-week cap on a lift gives way to the level gate with nothing
  said (E5).
- An injury leaves a day with two holds and no note (E8).
- A weight lowered after two misses: the lift says it came down, but not
  that it is now under the bar or at 0.

### Finish rules that read oddly

| What was done                                                | Outcome                                                   |
| ------------------------------------------------------------ | --------------------------------------------------------- |
| 2 of 4 sets made, the rest skipped                           | step, +2.5 kg (`sessionSets.ts`, `needed = min(2, sets)`) |
| [5, 5, 5, 2]: the last set tried and failed                  | miss                                                      |
| Every set at RPE 10, reps made                               | holds for ever, never steps or eases                      |
| Plank held 60 s, well past its target                        | the target climbs 5 s a session                           |
| Squat missed most sessions for 7 weeks, on alternating slots | never lowered: the miss counter is per slot               |

Skipping a set beats trying it and failing it.

### The default hybrid week

3 lifts and 3 runs lays out Mon to Sun as `L R R L L R -`: runs on Tuesday
and Wednesday back to back, full-body lifts on Thursday and Friday back to
back, Sunday empty. 4 and 3 is `L R R L L R L`. A full-body day sits on the
long run's eve in 9,530 hybrid plans, every one with a rest day free to
take it. Lift13's rule holds for split weeks (0 lower or legs days on the
eve); a full-body day carries leg sets and is not covered.

## 4. Locked decisions worth reopening

| Lock                                  | What it says                                        | What the sweep measures                                                                                                                                                                    | What the evidence says                                                                                                                                                                                            |
| ------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lift21 / ADR-0013 against Eng1 call 5 | time sizes a day; bands judge and do not shape      | E4: at 60 minutes, 2 and 3-day plans lose the triceps and side-delt lifts call 5 added, in 12 to 15 of 15 plans, while calves and abs keep two                                             | lifting-evidence §2.4: every muscle twice a week is "a sensible default, not a proven floor"; ACSM 2026 asks for all major groups. Keeping the cut order and changing which lift goes first stays inside ADR-0013 |
| Eng1 call 1 (deferred by Ship2)       | the hybrid week's default layout waits              | back-to-back runs and back-to-back full-body lifts in the default 3 + 3 week; full-body on the long run's eve in 9,530 plans with a rest day free                                          | §2.19 and §3.5: separate conflicting sessions; "avoid heavy legs within about 24–48 hours of a key run"                                                                                                           |
| Role table: running = strength row    | Support my running takes the strength row           | identical in 120 of 120; 17 leg sets a week at 3 days / 60 minutes and 25 at 4 / 75, beside 3 runs (sets of lifts whose main muscle is quads, hamstrings or glutes; deadlifts not counted) | §3.5: "leg volume kept low (4–8 hard sets a week) and trimmed as mileage builds". The 5-rep loading matches the evidence; the volume does not                                                                     |
| Role table: fat loss = size row       | Lose fat takes the size row                         | identical in 120 of 120, so the goal question has four answers for five options                                                                                                            | not contradicted; the cost is a question that reads as a choice and is not                                                                                                                                        |
| Lift4 (6), (7), kept F4               | a step when every set hits; two misses, 10% lighter | §5: misses in 71% of clean seasons; a session's first lift misses or comes down in 26% of sessions, 39% for an advanced strength plan                                                      | decisions.md L4: day-to-day 1RM noise is 3–5.5%, "so one session says little"; intermediates progress weekly; the 10% drop is convention, short for advanced lifters                                              |
| Lift4 (6), kept F9 / L11              | no automatic step over about 15%                    | stall in 12% of clean seasons: beginners 34%, home and minimal 16–17% against full gym 2%                                                                                                  | the line built for L11 tells the person; the wait itself is still there for dumbbell beginners                                                                                                                    |
| Kept F12 / L16                        | 9 quad sets against ACSM's 10 is kept               | `acsm-size` in 59% of Build muscle seasons: every 2-day plan at any length, 3 days / 60 in 14 of 18, none at 4 to 6 days from 60 minutes; quads 204, chest 164, shoulders 142              | Pelland 2025 has no step at 10. The 2-day figure is a larger gap than the 9-against-10 the answer weighed, and it is chest and shoulders too                                                                      |
| Lift4: the plan follows the person    | a logged weight is the plan's next weight           | E2: 600 typed for 60 becomes 602.5 kg                                                                                                                                                      | none needed: it is a guard, not a training rule                                                                                                                                                                   |
| Lift4: `needed = min(2, sets)`        | two made sets are enough to step                    | 2 of 4 steps; 4 tried with the last failed misses                                                                                                                                          | no evidence either way; the two rules together reward skipping                                                                                                                                                    |
| Kept F23                              | a set taken lighter stays lighter                   | not swept here: the virtual lifter does not drop sets                                                                                                                                      | —                                                                                                                                                                                                                 |

## 5. The kept coaching findings, counted

Clean cohort: 1,800 seasons × 26 weeks, 95% attendance, starting 3 reps in
reserve. Three lifter models (base, one that picks up heavier, harsh), so a
range across them is the model's, not noise.

| Finding           | Base                        | Picks up heavier | Harsh | By which answers (base, unless said)                                                                                                                                                                                       |
| ----------------- | --------------------------- | ---------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `misses` (F4)     | 71% of seasons              | 71%              | 95%   | goal: Get stronger and Support my running 83%, Build muscle and Lose fat 62%, general 65%; level: beginner 80%, intermediate 52%, advanced 82%; length: 56% at 30 minutes rising to 81% at 75; kit and sex within 8 points |
| `stall` (F9)      | 12%                         | 16%              | 32%   | level: beginners 34% (49%, 81%), intermediate 1%, advanced 0% (harsh 8% each); kit: home 16% and minimal 17% against full gym 2% (22 / 22 / 6%, harsh 33 / 38 / 26%); harsh rises with days, 16% at 2 to 45% at 5          |
| `acsm-size` (F12) | 59% of Build muscle seasons | 59%              | 59%   | days and length only: every 2-day plan; 3 days / 60 in 14 of 18, 3 / 75 in 6 of 18; none from 4 days at 60. Muscles: quads 204, chest 164, shoulders 142                                                                   |
| `acsm-heavy`      | strength plans only         | same             | same  | borderline: it turns on the 3-in-reserve assumption (squat 87, bench 78, deadlift 74 of 120 full-gym strength seasons)                                                                                                     |
| `acsm-coverage`   | 0                           | 0                | 0     |                                                                                                                                                                                                                            |

What each lift-session ended as, loaded lifts (682,000 lift-sessions a model):

| Model            | Hold | Miss | Reps up | Step | Lowered |
| ---------------- | ---- | ---- | ------- | ---- | ------- |
| Base             | 48%  | 16%  | 15%     | 12%  | 8%      |
| Picks up heavier | 46%  | 17%  | 16%     | 12%  | 8%      |
| Harsh            | 27%  | 23%  | 14%     | 16%  | 14%     |

One lift-session in four ends as a miss or a lowered weight on the base
model, and more than one in three on the harsh one.

A session's first lift ends as a miss or lowered, base model, by goal and
level (beginner / intermediate / advanced): Get stronger 28 / 33 / 39%;
Build muscle 31 / 12 / 18%; general 31 / 15 / 24%. Harsh, all goals:
32 / 40 / 39%.

True-max gain over 26 weeks, base (harsh): beginner squat +28% (+23%), bench
+20% (+15%); intermediate +7% / +6% (+5% / +4%); advanced +3% / +2% (+2% /
+1%). The plan's own rule failures were the same on all three models: 119
seasons under the bar, 42 at 0 kg, 37 over time.

## 6. Swept clean

- **Setup, 53,625 plans:** right number of lift days and schedule slots; no
  empty day; no lift twice in a day; no unknown exercise; **0 breaches of
  the injury table** for one limitation, pairs and all five together; every
  weight finite, on its grid and at or above the bar; 0 kg only for
  bodyweight lifts; sets and reps in range; one seed weight per lift.
- **Loads, 8,640 plans:** grid and bar clean in kg, lb and st, with and
  without small plates; starting loads rise with level, bodyweight and sex
  with 0 reversals; "prefer not to say" lands between female and male.
- **Hybrids, 62,650 plans:** lift and run slot counts right; picked days
  honoured whenever enough were picked; 0 lower or legs days on the long
  run's eve.
- **Seasons, 1,500 × 16 weeks and 1,800 × 26 weeks:** 0 crashes; 0 failures
  of the sim's `unexplained` (kg), `week-sets`, `stash`, `week-number`,
  `home-train`, `normalise`, `not-landed` and `race-weeks` rules.

## 7. Not findings

- lb plans "off the grid" in seasons: the sim's virtual lifter lifts kg
  weights, and the plan follows them (`lbCause.test.ts`). The app is right.
- A home gym with `pullUpBar` undefined is treated as having one: only an
  account from before the question; setup always sends a boolean.
- `acsm-heavy` counts were inflated by the harness's own tracked list until
  filtered to lifts in the season.

## 8. For the running fork

In the random seasons: `verdict-slow` in 43, `race-unresolved` in 9 ("still
preparing for the 10k" two months after it), `not-counted` in 7.
