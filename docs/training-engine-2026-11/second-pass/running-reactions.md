# Running plans in detail: what they prescribe and how they react (30 November 2026)

Research only, on the tree at `1b5f079` (the first audit's commit). This pass
walked what the first audit did not: the paces each session is given, time
limits, the verdict after a run and what it feeds, the benchmark the app
derives and when it moves, the run-walk ladder and the starter goal and what
follows them, switching goals, coming back after a break, runners who never
run what the plan says, goal paces, trail climb and heat.

Nothing here repeats `docs/training-engine-2026-11/` (new runners capped at
3, adjacent days, "Good runway", marathon benchmarks reading slow, the
occasional runner with no quality, 2 km long-run steps, the ultra
back-to-back, rung by minutes, no lower bound on a race time, Riegel, the
empty plan after recovery, a moved race date). Where a finding touches one
of those it says so.

Every harness is in `harnesses/running/` beside this file as `.ts.txt`. To run one,
copy it to `src/__scratch__/running/` without the `.txt` and run
`npx vitest run src/__scratch__/running/<file> --reporter=verbose --silent=false`.
Line numbers are at `1b5f079`.

Severity: **A** wrong data or could hurt, **B** wrong or confusing plan,
**C** improvement. "Reproduced": a harness prints it. "Read only": from the
code.

## What was run

| Harness                                                                          | What it drives                                                                                                                              | Size                                                           |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `perfectVerdict.test.ts`                                                         | Every run template, launched through `computePlanMetadata`, run exactly at its prescription, judged by `plannedRunVerdict`                  | 128 templates × 7 VDOTs (26 to 60)                             |
| `timeLimits.test.ts`                                                             | `generateRacePlanV2` and `generateRollingPlan` with the session limits Settings offers, each session timed at the runner's own paces        | 5 VDOTs × benchmark or none × 4 limits × 6 goals × 3 to 5 days |
| `goalTempo.test.ts`                                                              | Season simulator: half and marathon with a typed goal time at 0 to +5 VDOT, the A6 ease-week nudge evaluated each morning                   | 60 seasons                                                     |
| `derive.test.ts`                                                                 | Season simulator, 30 weeks: the derived benchmark, the time trials, the easy-run verdicts by quarter                                        | 60 seasons                                                     |
| `starterNext.test.ts`                                                            | A finished starter, then the goals the app offers next                                                                                      | 2 starters × 5 next plans                                      |
| `goalSwitch.test.ts`                                                             | A plan with no race date switched to another goal at week 16, through `buildPlan`                                                           | 15 switches                                                    |
| `breaks.test.ts`, `breaks2.test.ts`, `sweep2.test.ts` (part 1)                   | Breaks of 1 to 6 weeks mid-plan                                                                                                             | 120 + 24 + 126 seasons                                         |
| `habits.test.ts`, `shorter.test.ts`, `sweep2.test.ts` (part 2), `ladder.test.ts` | The runner model wrapped (in the harness only) to run 130%, 90%, 85%, 80%, 75%, 40% or 20% of each session, or easy runs at marathon effort | 30 + 18 + 108 + 9 seasons                                      |
| `climb.test.ts`                                                                  | Race plans across typed climbs, 0 to 20,000 m                                                                                               | 22 plans                                                       |
| `mpace.test.ts`                                                                  | Marathon pace three ways; half goal paces against threshold; a hot first time trial                                                         | VDOT 30 to 60                                                  |

## Findings, most serious first

### 1. (A) A timed session counts as done with any run, and the run-walk ladder moves on runs of any length — reproduced

- Repro: `ladder.test.ts`. A new runner on the starter goal who stops every
  session after 20% of it (6 minutes: the 5-minute warm-up walk and one
  minute) climbs `run_walk_1` to `run_nonstop_30` in nine weeks, the same
  weeks as at 100%, and Home counts 27 of 27 sessions done. The same at
  40%. On a 5K race plan and Build to 5K the six run-walk weeks advance
  identically at 20%, 40% and 100%, then plan `easy_20` to `easy_40` runs
  the runner is doing 6 to 8 minutes of.
- How often: every cut-short season swept (6 of 6 at 20% and 40%).
- Expected: a run-walk week moves on when its sessions were done, and a
  timed session counts when most of its minutes were run (the 70% the
  distance runs use, for example). The ladder exists to repeat a stage
  until the runner can do it.
- Cause: the ladder counts days with any saved run
  (`starterPlan.ts:141` `nextStarterStage`, fed by `newRunner.ts:228`),
  and a saved run is any of 50 m and 30 s (`runStatsEligibility.ts:81`).
  Home's claim checks a floor only on a template with a distance
  (`scheduledRunCompletion.ts:145`; `runClaims.ts:116` maps distances
  only), so every timed session (run-walk, `easy_X`, tempo, intervals by
  time, time-on-feet long runs, back-to-backs) is claimed by any run that
  day.
- Lock: Eng1 call 14 ("the run-walk ladder moves on done weeks") and the
  starter's "two running days" say when a week is done, not what a done
  run is; PR-J P2 (70%) covers distance only. Not covered.

### 2. (A) The re-entry after a three-week break ends in one jump that breaks the 15% hold — reproduced

- Repro: `sweep2.test.ts` (test "re-entry exit"), `breaks2.test.ts`. A
  regular runner (200 min a week, with a starting point) on Build to 10K,
  four days, three weeks off: weeks 13 to 16 at 127 min with a 6 km long
  run, then week 17 at 196 min with 10 km (+54%, two rungs). Keep fit
  +43 to +61%, Faster 5K +54 to +62%, Build to 5K +35 to +56% (all 6 to
  10 km). New runners +32 to +51% (6 to 8 km). Race plans: 10K +33 to
  +49%, half +38 to +40% (8 to 12 km in one), marathon +32 to +37%.
- How often: 126 seasons (3 runners × 7 goals × 3 or 4 weeks off × 3 to 5
  days). 79 have a week after the break more than 30% over the week
  before. 21 of those are the occasional runner's climb from 60 minutes
  (60, 80, 100), which the first audit's evidence check (item 13) already
  noted; 42 are the week the re-entry ends (21 days after the first run
  back); the rest are early in a race block's re-entry (+32 to +40%). Every
  regular runner's rolling plan (16 of 16) goes from a 6 km to a 10 km long
  run that week.
- Expected: the first week after the re-entry held to about 15% over the
  re-entry week, and the long run a rung over the longest of the last 30
  days.
- Cause: the weekly hold compares a week with the previous week as the
  same call computes it, with the layoff it is given now
  (`runScheduler.ts:4340` `heldWeek` for a rolling plan, `:3183`
  `blockWeekRuns` for a race block). The re-entry is only that layoff
  input (`rollingRun`'s `detrained`, `runScheduler.ts:3975`;
  `LAYOFF_REENTRY_DAYS`, `layoffDetection.ts:81`): once it reads `none`,
  the week before is recomputed at the plan's full level and the hold sees
  no step. A runner with a starting point is not held to the runs done
  either (the two-rung long run).
- Lock: breaks Run24 (6) (15% over the last week that was not a cutback)
  and Eng1 call 13 (one rung after a done week). Run15 sets the re-entry,
  not its end. Not covered.

### 3. (B) A runner who runs 80 to 90% of every session is frozen for the whole plan while Home ticks every run — reproduced

- Repro: `sweep2.test.ts` (test "a fixed share of every run"),
  `shorter.test.ts`. An occasional runner (setup: 60 min a week) running
  90% of every session: 80 min a week and no long run in any of 13 build
  weeks of a half marathon, longest run done 3.9 km, Home 76 of 76 done.
  At 100% the same plan builds to 259 min and a 20 km long run. A regular
  runner at 90%: the long run held at 12 km (10K, half) or 14 km
  (marathon) all build, against 30 km at 100%.
- How often: occasional runner, 27 of 27 race plans (10K, half, marathon ×
  3 to 5 days × 80, 85, 90%) have no long run at all in the build. Regular
  runner, 27 of 27 frozen at 12 or 14 km. New runners (no starting point)
  still climb, to 8 to 12 km.
- What is said: Run24 (11)'s long-run check (`raceLongRunCheck`) speaks
  only late, from 3 weeks before a half's taper and 8 before a
  marathon's, because its reach adds 2 km a week for every week left.
- Expected: one meaning of done. Either the climb counts a run at the
  share Home counts it at, or a held plan says it is holding and why
  ("you've been finishing a little short, so the plan is staying here").
- Cause: the climb counts a rung done only within 95% of it
  (`DONE_RUNG_SHARE`, `runningBaseline.ts:309`; `doneRungOf` `:287`) and
  `climbFromDone` (`:269`) holds a step that wasn't done; the other runs
  climb the same way from 90% of themselves plus 10 minutes, which rounds
  back to the same tier. Home counts at 70% of a distance
  (`scheduledRunCompletion.ts:22`) and nothing on time (finding 1).
- Lock: Eng1 call 13 (one climb rule), PR-J P2 (70%). The first audit's
  evidence check (item 15) noted that the two shares disagree; not this
  result. Not covered.

### 4. (B) Time limits time interval sessions and time trials at the template's minutes, so slower runners get sessions well past their limit — reproduced

- Repro: `timeLimits.test.ts`. VDOT 26 with a confirmed benchmark and a
  45-minute session limit: `5x1k` fitted from `6x1k`, its own card says
  "about 65 min"; `10k_pace_3x2k` "about 65 min"; `12x200` "about 55
  min"; the 5 km time trial's card says "45 min" and takes 60 at their
  pace. With a 30-minute limit `8x400` is the fit and its card says
  "about 50 min".
- How often: 90 plans per cell. Confirmed benchmark: with a 30-minute
  limit 87 plans hold a quality session over 35 minutes at the runner's
  pace; with 45, 52 plans (128 tempo or interval sessions over 50
  minutes, most with a card that itself states more than 45); with 60, 8.
  Runners at VDOT 34 and under (a 5K slower than about 27:30).
- Expected: the limit fits a session at the minutes its card states.
- Cause: `runTimeLimits.ts:41` `plannedRunMinutes` sizes only a long run
  at the runner's pace; everything else is `estimatedDuration` (4 × 1 km
  is 34 minutes, which assumes repeats at about 3:40 /km). The card times
  the same session at the runner's interval pace (`runDose.ts:64`), and a
  time trial's card uses the template's minutes even with a pace
  (`runDose.ts:30`).
- Lock: Eng1 call 10 says every minutes check, time limits included, uses
  the stored pace; the code does it for long runs only. Call 19 (template
  minutes when no pace is known) does not apply. Not covered.

### 5. (B) A stretch half-marathon goal puts goal-pace tempos above threshold, and the misses fire "Take this week easier?" — reproduced

- Repro: `goalTempo.test.ts`, `mpace.test.ts`. A half goal 3 to 3.9 VDOT
  above the runner is 8 to 21 s/km faster than the fast edge of their own
  threshold band, at every VDOT from 30 to 60 (+2 is 3 to 4 s). In 16-week
  half plans at +3.9, 3 to 5 of the 10 tempos read "slow" (the runner model
  cannot hold above threshold), and the A6 pace-miss nudge shows 2 to 4
  times in the build. At +5 (a long shot) the goal pace is withheld and
  nothing fires. Marathon goals at the same gaps stay at or under
  threshold: every tempo on, no nudge.
- How often: 5 of 6 half seasons at +3.9 show the nudge; none of the other
  54 (half at +3, two seasons, had 2 to 3 slow tempos, not close enough
  together to fire it).
- Expected: A2 keeps 5K and 10K goals out of tempos because their goal
  pace is faster than threshold and belongs in intervals. The same holds
  for a stretch half: cap a goal-pace tempo at the threshold band's fast
  edge, or enrich the half only while the goal is within reach. And a
  pinned goal-pace tempo run slower than the pin is not a sign of fatigue.
- Cause: `racePace.ts:117` withholds only a long shot; the nudge counts a
  goal-pace tempo's "slow" as a miss (`easeWeekNudge.ts:324`).
- Lock: A2 (the gate), A6 (the trigger). Neither covers the interaction.

### 6. (B) After the starter goal, the next plan skips Run24 (8): tempo and 1 km repeats before a 40-minute run — reproduced

- Repro: `starterNext.test.ts`. A new runner who has just finished the
  30-minute starter (longest continuous run 30 minutes) and takes a goal
  the app offers next, on three days: Build to 10K holds a fartlek in
  week 0, a 3 km time trial in week 1, `4x1k` in week 4 and `tempo_20` in
  week 5; Keep fit `8x200` in week 4; a 5K eight weeks out `4x1k` in week
  3 and `5k_pace_5x800` in week 5; Build to 5K on two days `tempo_20` in
  week 4. The long run goes from 30 minutes to `long_6k` (48 minutes at
  their 8:00 /km) in week 1.
- How often: 10 of 10 next plans hold tempo or repeats within 5 weeks (the
  weeks ahead as `generateRollingPlan` and `generateRacePlanV2` lay them
  out on the day of the switch, from the starter's saved runs; the
  simulator does not switch goals itself).
- Expected: Run24 (8): "a block begun as a new runner gets no tempo or
  1 km reps until continuous runs reach 40 to 45 minutes; strides or 6 x 1
  min pick-ups by time until then." A starter graduate is that runner.
- Cause: a finished starter sets the end of a new runner's first weeks to
  the week before it finished (`starterNewRunnerUntil`,
  `starterPlan.ts:229`, read by `profileNewRunnerUntil`,
  `newRunner.ts:110`), so the next plan is not "begun as a new runner"
  (`runScheduler.ts:4276` and `:4281` for a rolling plan, `:2237` for a
  race block) and the 40-minute gate never applies. Read only: even where
  it applies, `beginnerQualityWeek` (`newRunner.ts:52`) reads a run's whole
  duration, so the starter's own `run_nonstop_30` (5 minutes' walk, 30
  running, 5 walking: 40) passes as 40 minutes in one go.
- Lock: Run24 (8). The code's reading of who is new excludes the starter's
  graduates; nothing locks that.

### 7. (B) The benchmark freezes at the first effort, and the summary and the easy cue keep judging against it — reproduced

- Repro: `derive.test.ts`. A new runner, three days, 30 weeks (Build to
  10K, Faster 5K, Keep fit, a half): the first effort, a tempo's or
  repeats' work in week 10 read 1.5 VDOT under the runner (27.4 against
  28.9), sets the benchmark. Four later 5 km time trials (true VDOT 29.1
  to 31.8) never move it, whether the person accepted it or not. Easy runs
  read "Faster than easy today" on 0 to 2 of 12 to 13 in weeks 8 to 15, 4
  to 11 of 14 to 16 in weeks 15 to 22, and 14 to 18 of 16 to 18 in weeks
  23 to 30, at the runner's own easy pace (Build to 10K: 0/12, 11/16,
  18/18).
- How often: 8 of 10 new-runner three-day seasons; the two 10K race plans,
  whose first effort was the plan's 5 km trial read above the runner,
  stay clear, as do four-day seasons whose first effort read close to
  true (0 to 1 of 16). Occasional and regular runners gain less and stay
  mostly clear (at most 3 of 17).
- Expected: the plan's own time trials are there to move paces. A trial
  faster than the stored benchmark replaces a pending one, and the easy
  verdict and the run screen's easy cue are not held against a band the
  runner's latest effort has passed.
- Cause: the derive never replaces a stored benchmark
  (`useRunFitnessAutoDerive.ts:103`). A later trial reaches it only
  through the run summary's tap, and once the person has paces a faster
  one is Pro (`paceUpdateAccess.ts:29`). The verdict reads the stored
  benchmark (`plannedRunVerdict.ts:129`), and the easy cue the accepted
  one (`Run.tsx:944`, read only). The simulator never taps an offer, so a
  Pro runner who accepts after each trial is not affected.
- Lock: Run24's STATUS of 13 November and Eng1 call 11 settle who may take
  faster paces; RUN-EV-08 lets a pending one judge runs. What a stale
  benchmark then says to a free runner is not covered. Distinct from the
  first audit's R-E (a benchmark read slow from a marathon).

### 8. (B) Switching a plan with no race date to another goal restarts it at its opening — reproduced

- Repro: `goalSwitch.test.ts`. At week 16: an occasional runner on Build
  to 10K (12 km long runs, 210 to 225 min a week) who switches to Keep fit
  or Faster 5K gets `long_6k` (43 minutes) and about 133 min a week (−40%),
  with the opening's fartlek, a 3 km time trial and hills again. A new
  runner on Faster 5K at 10 km and 160 to 173 min who switches to Build to
  10K gets `long_6k` and about 140 min. Regular runners with a starting
  point open at their setup's 10 km.
- How often: 15 of 15 switches start at week 0 of the new goal.
- Expected: the new goal starts where the runner is: their long run of the
  last 30 days and their week, as a race plan set up mid-way does.
- Cause: `planBuilder.ts:1023` keeps the plan's week only for the same
  goal ("a new one, or a new goal, starts at its first week"); Run plan
  fills a starting point from the runs only for a race
  (`RunPlanSettings.tsx:608`); the hold to runs done only ever holds
  down.
- Lock: none found. The same family as the first audit's moved race date
  (plan-changes F9, fixed in an open PR), on a path that fix does not
  touch.

### 9. (C) "Marathon pace" is two numbers: the long run's blocks are faster than race day for slower runners — reproduced

- Repro: `mpace.test.ts`. The marathon band (a fixed 81 to 85% of VO2max,
  `runPaces.ts:143`), which a marathon plan's race-pace blocks run at
  without a goal time (Run24 (9)), against the runner's own marathon
  equivalent (Daniels–Gilbert, `vdotFromRace`) and race day's Riegel pace:
  VDOT 30, band 6:35 to 6:50 (middle 6:43) against 6:52 and 6:58; VDOT 40,
  5:21 against 5:27 and 5:29; VDOT 50, 4:28 against 4:31 and 4:32; VDOT 60
  the same. A 4:50 marathoner's blocks are 9 to 15 s/km quicker than the
  pace race day gives them.
- Expected: one marathon pace, the runner's own equivalent, which slows
  with the race's duration (the first audit checked T and I against
  Daniels, not M).
- Lock: Run24 (9) names the band, not its numbers.

### 10. (C) A 30-minute session limit removes every time trial — reproduced

- Repro: `timeLimits.test.ts`. With no benchmark and a 30-minute limit, 90
  of 90 plans hold no time trial (30 of 90 hold none without a limit, the
  first audit's R-H). The 3 km trial is 35 minutes (15 minutes' warm-up, 10
  cool-down; `workoutTemplates.ts:971`), and with no shorter trial the fit
  falls back to `easy_30` (`runTimeLimits.ts:108`). A runner with paces
  also loses the five-weekly re-test. First paces can still come from a
  tempo's work where the plan holds one.
- Lock: Run24 (4) (a trial is fitted only to a shorter trial), Eng1 call
  11 (first paces from the week-2 trial).

### 11. (C) The trail threshold is the same at 5K as at 100K — reproduced

- Repro: `climb.test.ts`. 10 m of climb a kilometre makes a trail plan
  (`runPlanTiming.ts:110`): a 5K with 60 m (a rolling course) or a 10K
  with 150 m gets long runs in time, hills and climbs, and no tempo, no
  repeats at a pace and no time trial in the whole plan; the same race at
  0 m holds `tempo_20`, `4x1k`, `time_trial_5k`, `5k_pace_4x800`. The
  bound takes 20,000 m on a 5K (4,000 m a kilometre, `:119`); the plan
  caps the long run at 150 minutes and says "A trail plan".
- Lock: Run26 (2), a Tropos heuristic. Reopens it.

### 12. (C) A hot day's first time trial sets first paces low — reproduced (numbers), read only (path)

- `mpace.test.ts`: at a temperature plus dew point of 145 to 165 °F, a
  25:00 5K effort reads 25:56 to 26:45, VDOT 36.7 to 35.4 against 38.3.
- With no benchmark, `heatHoldsBenchmark(best, 0)` is false
  (`runPaces.ts:729`), so the run summary's first paces
  (`resolveFirstPaces`, `:534`) and the derive take the hot trial as it
  is. The app showed the runner the slowdown it expected
  (`heatSlowdown`).
- Lock: Run27 (14) stops a hot run lowering a benchmark, not setting the
  first one.

### 13. (C) A time trial in the first week or two back from a short break — reproduced

- `breaks.test.ts`: after a one or two week gap, regular runners on 10K,
  half and marathon plans get the 5 km trial 7 to 14 days back, beside
  hills or `4x1k`. The trial is on a fixed beat (`holdsTrial`), and a
  slower result is offered free. Move a trial that falls in the first two
  weeks after a gap.

### 14. (C) A time trial run on a treadmill gives nothing and nothing says so — read only

- `benchmarkEfforts.ts:118`: a treadmill trial is not an effort
  (`isPaceEligible`), and the summary does not judge it. The plan's next
  trial is five weeks on, and nothing tells a treadmill runner the trial
  needs a run outside.

## Swept clean

- A runner who runs exactly what the screen prescribes is "on" for every
  judged session at VDOT 26 to 60: easy, strides, pick-ups, progression
  finishes, tempos, cruise intervals, sharpeners, goal-pace tempos and
  races (315 judged, 315 on; 581 not judged by design: intervals, run-walk,
  race-pace long runs, time on feet). `perfectVerdict.test.ts`.
- What a session is prescribed agrees with what it is judged by: repeats
  at 5K, 10K and repetition pace come from the interval pace's VDOT; a
  progression's finish is threshold; a goal-pace tempo is pinned and
  judged against its pin; a heat-adjusted run is judged against the same
  eased table it was set; an extreme day's run is not judged.
- A plan's sessions read back as the effort they were: a tempo at its
  threshold pace and repeats at their interval pace give the same VDOT
  back.
- A runner who always runs 30% longer does not make the plan climb faster;
  one who runs easy at marathon effort is told "faster than easy" on most
  easy runs, correctly (`habits.test.ts`).
- Marathon goal times at a stretch stay at or under threshold: no slow
  tempos, no nudges.
- One or two weeks off: the plan holds and resumes. Three or more: no
  quality in the re-entry weeks (finding 2 is about how they end).
- The starter goal at 100% takes nine weeks and ends on 30-minute runs.

## Not checked

- Taper shapes, ultras' back-to-back, a second race in recovery, the
  empty plan after recovery: in the first audit.
- The ease-week nudge's "short sessions" trigger: the simulator saves no
  execution target.
- Tapping offers: the simulator never takes Pace Insight, so findings 7
  and 12 assume a person who doesn't, or can't (free).
- One seed throughout (two in `goalTempo`), the base runner model.
