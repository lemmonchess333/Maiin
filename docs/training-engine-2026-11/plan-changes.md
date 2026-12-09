# Plan changes after setup: what was tested and what was found (30 November 2026)

Task: everything a person can do to a plan after setup, driven through the
real builder and the server's sanitisers, from mid-plan states captured out
of the repo's simulator. Research only: no tracked file edited, no git.

Severity: A = could hurt someone or stores wrong data; B = a wrong or
confusing plan; C = an improvement. Confidence: "reproduced" = a harness
test prints it; "read only" = from the code, not run.

## How it was tested

Harness: [`harnesses/change/`](harnesses/change/). Its printed outputs
(`*.out`) were not kept; each test prints its own again.

- `lib.ts`: setup as the app writes it; `savePlan` runs a builder output
  through the client validator, `profileSanitizer`, `validatePlanPayload`,
  `sanitizeProgramState`, `mergeChangedFields` and the whole-race-goal write,
  as `configurePlan` does; `openOn` runs the rollover for a date; `send`
  sends a programme command to the real server handler; `check` is the
  invariant list.
- `snapshots.ts`: every morning of a simulated season (`simulateLiftSeason`),
  picked at day 0, 2, 6, 7, 37, 60 and race −15, −8, −6, −3, −1, 0, +1, +2,
  +8, +15, +30.
- `runSave.ts`: the Run plan editor's save, copied from `RunPlanSettings.tsx`
  855 to 1035.
- Tests and what each printed: `sport` (sport added/removed), `liftEdit`
  (3,162 lift-plan saves), `runEdit` (8,297 run-plan saves), `clock`,
  `delete`, `commands`, `probe1/2`, `repro1` to `repro7` (the findings below).

Limits. (1) The harness does not run the server's daily race sweep, so
after-race states come from the simulator's own snapshots. (2) The
simulator's profile has `gender`, not `sex`, and saves workouts with
`committedExercises: []`; the harness fills both. (3) Most of the 8,297 run
saves passed no recent runs; the findings that depend on them (F6, F9) were
re-run with the runs the editor reads. (4) `liftEdit.out` rows for equipment
`"none"` are my mistake (not a real value): ignore them. (5) Not triaged:
level and goal changes in `liftEdit.out` beyond "no throw, no refusal";
`applyEaseWeek`, `transitionRunDay`, `overrideRunDay`,
`setManualRunCompletion` and `setNextWorkout` were not driven; saved-run
claims (`computeClaims`) were read, not run.

## Findings

### F3 (A, reproduced): changing lift days in race week, or the week after a race, halves working weights for good

- Repro: hybrid 3 lifts + 4 runs, race Sunday 28 June. On 25 June (race −3)
  or 30 June (race +2) open Lift plan, change 3 days to 4, Save.
  (`repro1.test.ts` R4, R4b.)
- Observed: squat 85 kg becomes 42.5, deadlift 120 becomes 60, and four
  weeks later they are still 42.5 and 60, progressing from there. Done in
  race week before the rest, the half is halved again (squat 20 kg with the
  stash at 42.5; Romanian deadlift 17.5, under the bar).
- Expected: the weights the plan held before race week.
- Cause: a days change builds new slots with no `performanceHistory`, and
  `seedStartingLoads` (`startingLoads.ts:457`, the `fromSets` branch at
  500 to 540) prefers the last saved session's load over the old plan's own
  weight. `lastLoadFor` (`carriedLoads.ts:44`) takes the last session
  whatever kind it was, and the last session is race week's half-weight
  one. `ProgrammeSettings.tsx:637` passes the last sets on every save.
- Same shape, smaller: after an "Easier today" session a days change
  carries the eased weights (deadlift 45 to 42.5, squat 37.5 to 32.5, bench
  25 to 22.5).
- Not affected: "Rebuild for N minutes" at the same day count keeps weights.
- Lock: none found that covers it. Lift21 and Pgm5 say a days change
  rebuilds; neither says weights should come from a deliberately light day.

### F9 (B, reproduced): moving a race date by a week starts the plan again from the bottom

- Repro: marathon plan, race 28 June, on Monday 25 May (5 weeks out), runs
  read (26 km and 24 km long runs in the last 9 days). Run plan: move the
  date to 5 July, Save. (`repro7.test.ts`.)
- Observed: "week 0 of 6". This week's hills and cruise intervals become
  easy 40s and Sunday's long run goes from 28 km to 14 km; then 16, 24, 18,
  taper. No quality session in any of the six weeks. Moved 14 days: 14, 16,
  18, 24, 14. Half marathon, 18 km run the day before: 10, 12, 14, 14 km
  (was 18). Saving the same race with nothing changed keeps everything.
  The first week is certain; later weeks were rolled without new runs
  logged, so read them as the plan's default.
- Expected: the same plan, a week longer, from where the runner is.
- Cause: `continuingRacePlan` (`racePlanContinuation.ts:14`) continues only
  the same distance and date; anything else is a new plan with a lead-in
  week, and the recent runs passed do not lift its starting long run.
- Told: the toast "Race plan saved". Nothing before the save says the plan
  starts again.
- Lock: none found for a date move. (R3-backtoback covers a NEW race.)

### F1 (B, reproduced): a lift-plan save rebuilds a trail race's week without its climb

- Repro: trail 50K with 2,000 m climb, hybrid. Any Lift plan save on a
  Monday or Wednesday (`repro2.test.ts`, with a control that passes the
  climb): 26 of 28 saves differ from the control.
- Observed: `climbs_4x5min` becomes `time_trial_5k`, the long run 195 min
  becomes 165; day 1 `downhill_4x60s` becomes `fartlek_30`; a half with
  1,200 m: `long_time_75` becomes `long_10k`. `runPlan.raceGoal` loses
  `climbM`. Nothing puts it back until Monday's rollover, which reads the
  profile.
- Cause: `liftPlanInput.ts:182` to 186 builds the race goal from distance,
  date and event name only; `SavedLiftPlan` carries no climb or goal time.
  Stop lifting and Add lifting go through the same input.
- Lock: none.

### F2 (B, reproduced): a lift-plan save in a race build week gives back the trimmed leg sets

- Repro: hybrid 3+4 with "lighter legs" on, 15 April, Save with nothing
  changed (`repro1.test.ts` R1): 40 sets become 44 (squat 3 to 4, leg curl
  2 to 3, deadlift 2 to 3). The profile still says `raceLegTrim: true`, and
  Monday trims again.
- Cause: `liftPlanInput` passes no `raceLegTrim`; `raceLegTrimNow`
  (`planBuilder.ts:925`) reads that as off.
- Lock: none; Run11's trim is meant to hold all block.

### F4 (B, reproduced): a swap to a barbell lift can land under the empty bar

- Repro: add a shoulder injury after setup: `landmine-press` at 7.5 to
  15 kg on every persona (setup gives 20). Home gym to full gym:
  `overhead-press` 3×8 at 15 kg.
- Cause: `weightAfterExerciseSwap` (`startingLoads.ts:370`) scales by ratio
  with no `BAR_KG` floor; `addedExerciseWeight` (line 359) and the seed
  path (line 552) both floor at the bar.

### F3b (B, reproduced): a days change while the last sets cannot be read drops earned loads

- Intermediate, 4 to 5 days, `fetchLastSets` returning nothing (offline or
  a failed read): squat 130 to 97.5, deadlift 157.5 to 117.5, press 60 to 50. With the sets read: 127.5 and 155. The save goes ahead either way and
  says "Plan updated".

### F8 (B, reproduced): a plan with no race date, made late in the week, counts the stub as week 1

- Made Sunday 23:00: week 1 is a 6 km long run "today"; Monday is plan
  week 2 with a 3K time trial on Wednesday (Eng1 call 11's week-2 trial,
  after one hour of week 1). Race plans have a lead-in week; no-date plans
  and the starter have none. (`clock.test.ts`, `repro4.test.ts`.)

### F7 (B/C, reproduced): cancelling a race in race week leaves lifting in race week

- `raceWeek: "race"` stays: two lifts rested, one at half weight; next week
  is the "after" week at 2 sets; normal a fortnight on. 252 flags in the
  run sweep. `raceLegTrim: true` stays on the profile (does nothing).

### F5 (C, reproduced): a days change mid-week drops the week's done marks

- Intermediate, Thursday, 3 of 4 done, change to 3 days: Home's count says
  3 of 3 while the plan has 0 of 3 marked and 2 still offered; to 2 days:
  "3 of 2". `keepWeekProgress` (`planBuilder.ts:797`, 811) runs only when
  the day count is unchanged.

### Observations (lower confidence)

- A run move that puts a hard run beside another is accepted by the server
  (41 of 308 applied moves); the app warns first (`runReschedule.ts`
  `beside_hard`). Working as designed.
- Removing lifting leaves `raceLegTrim: true` on the profile (inert).
- A new runner back in race week after 5 weeks away gets run-walks, then
  the 5K race on Sunday still planned.

## Locked decisions worth reopening

### L1. A new goal ends recovery (R3-backtoback, `newRaceSupersedesRecovery`, `runModeResolution.ts:161`)

- The lock: a new future race replaces the recovery weeks.
- Measured, with the runs read (`repro5.test.ts`): the day after a
  marathon, saving "a 10K in 8 weeks" gives easy 40 to 50 today, strides
  tomorrow, a fartlek on day 3 and a 14 km long run on day 7. Recovery had
  planned no long run. The day after a half: fartlek on race +3, 8 km long
  on +7.
- Beyond the lock: "Keep fit", "Build to 10K" and the starter do the same,
  and those are not races. `RunPlanSettings.tsx` has no check for recovery
  at all, and the builder's own comment says callers should not start a
  starter during one.
- Why it looks weak: the person asked for a next goal, not to skip
  recovery. Nothing on the screen says recovery ends; the toast is "Race
  plan saved". Safer: keep the recovery weeks and start the new plan when
  they end (the plan is longer by that much), or ask.

### L2. A deleted session only puts the plan back while nothing has moved on (ADR-0012, fifth amendment)

- Measured: 262 morning-after deletes restored sets, reps and weights
  exactly. A delete after the week has rolled leaves the plan as the
  session moved it.
- Why reopen: a wrong session logged on Sunday and deleted on Monday keeps
  its progression for good, and nothing tells the person which case they
  are in.

### L3. After a long layoff the lift plan waits for the person to accept an offer (Eng1 call 8)

- Measured: 14 months away, plan opened: same weights, full sets, unless
  Welcome back's offer is taken. Runs get a re-entry week without asking.
- Why reopen: the two sports answer the same absence differently, and the
  riskier default (full weights after a year) is the one that needs a tap
  to avoid.

### L4. A days change rebuilds the week (Pgm5, Lift21)

- See F3, F3b and F5: the rebuild is where weights and done marks are lost.
  The lock says exercises reset; it does not say weights or the week's
  marks do, and the dialog does not either.

### L5. A plan starts the day it is made (Run19) and the trial comes in week 2 (Eng1 call 11)

- See F8. At 23:00 on a Sunday the two together give a long run "today"
  and a time trial three days later.

### L6. Lift days and run days are laid out together (Eng1 call 1, deferred)

- A lift-day count change re-lays run days for hybrids. The sweep's "runs
  changed by a lift edit" flags are mostly this. Not verified as wrong, but
  the lift editor's dialog lists only lift changes.

## Design of the change flows: what the person is told and what happens

| Change                                | Told at the moment                                                                                                                                                                                                           | What happens                                                                                                                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lift plan, days changed               | "Changing your lift days rebuilds your weekly structure. Any exercises you've added, removed, or reordered will be reset… Week N, your history, and logged sessions [stay]" (`programmeChanges.ts:361`), then "Plan updated" | Also: this week's done marks go (F5); weights are re-seeded from the last session, halved if that was race week (F3) or dropped if the read failed (F3b); a hybrid's run days can move (L6). None of it is said. |
| Lift plan, anything else              | "We'll update your plan with these settings and keep your current workouts…"                                                                                                                                                 | True for the lifts. In a race block it also un-trims legs (F2) and, for a trail race, rebuilds this week's runs as a road week (F1).                                                                             |
| Injury added                          | The Changes list shows the injury                                                                                                                                                                                            | The swapped-in lift can be set under the bar (F4).                                                                                                                                                               |
| Run plan, race date moved             | Toast "Race plan saved"                                                                                                                                                                                                      | A new plan from week 0; long run and quality reset (F9).                                                                                                                                                         |
| Run plan, new goal in recovery        | Toast "Race plan saved" / "30-minute goal saved"                                                                                                                                                                             | Recovery ends that day (L1).                                                                                                                                                                                     |
| Run plan, race cancelled in race week | Toast                                                                                                                                                                                                                        | Lifting stays in race week for two weeks (F7).                                                                                                                                                                   |
| Stop running / Stop lifting           | "Your plan's run days come off your week." plus the goal that ends, "Add running here any time."                                                                                                                             | As said. Clean. Adding back starts from the profile, not from where the plan was (read only).                                                                                                                    |
| Session deleted                       | The delete dialog                                                                                                                                                                                                            | Plan restored only if nothing moved on (L2); the person is not told which.                                                                                                                                       |

Dead ends and split answers:

- After a race and its recovery the plan is empty. The prompt "Recovery
  complete: Keep your running going with a plan, or set your next race" is
  a banner on Train's Run tab only (`ProgrammeRunSection.tsx:1314`). Home
  has no recovery prompt (no match in `Home.tsx`, `todaySession.ts` or
  `homeHero.ts`); it shows the free runner's day. The starter goal, by
  contrast, is offered its next step on Home (`StarterDoneCard`). Same
  moment, two treatments.
- Home's week count and the plan disagree after a mid-week days change
  (F5).
- The Run plan editor has no confirmation step at all; the Lift plan
  editor has one for every save. The larger changes (a new plan, recovery
  ended) are on the side with no dialog.
- The run editor never shows this week before and after. The lift dialog
  lists settings changed, not sessions changed.

## Swept clean

- Sport added or removed: 48 runner-adds-lifting cases (4 runners × 4
  points × 3 day counts) and 30 hybrid drops. Run days never moved (bar
  F1), refusals correct (`last_sport`, `race_plan`, `not_on_plan`).
- Lift edits: 3,162 saves over 93 snapshots of 9 personas. No throw, no
  server refusal, no `undefined`, nothing dropped by the sanitisers,
  normalise idempotent, week numbers and phases kept.
- Run edits: 8,297 saves over 120 snapshots of 10 personas. No throw or
  refusal, 0 runs newly planned in the past, 0 done runs lost, 0 manual
  completions changed, no double halving in race week, 2 back-to-back hard
  days (a trail 50K cut to 2 run days, where the week has no room).
- Clock: 6 personas × gaps of 7, 14, 35, 91 and 420 days: coherent, and the
  next day's open changes nothing. Year end and Sunday-night setups
  coherent.
- Deletes: 262 morning-after deletes over 7 personas restored the day
  exactly; an earlier session of the same week is also put back.
- Commands: 912 run moves (308 applied; refused for a run already on that
  day ×287, a past date ×245, a race ×72), 59 skips, 74 lighter weeks (45
  applied and reverted to the same plan; refused when already light).
  0 invariant breaks from a move; one flag after a lighter week on a
  snapshot 4 weeks past its race (race plan left on a free-running
  profile), which is the missing server sweep, not the command.
- Saved-run claims (read only): same day first, then a day late; 70% of
  the planned distance; a treadmill run does not fill race day; a manual
  entry does.
