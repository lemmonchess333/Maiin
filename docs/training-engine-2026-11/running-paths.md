# Running engine: path sweep (30 November 2026)

Research only. Every setup a runner can give was driven through the real plan
code, then a season through the app's simulator (`src/test/sim`), at
`origin/main` 19e0a15. The harnesses are in [`harnesses/run/`](harnesses/run/);
their outputs were not kept, and each writes them again.

## What was run

| Sweep                                                | Size                                                                                                                                                       | Harness                                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Race plans                                           | 1,302 seasons: 7 distances (5K to 100K) × new, occasional and regular runners × 2 to 7 run days × 4 to 56 weeks out × start day × a share of sessions done | `sweep.test.ts` with `SWEEP_PART=race`                                                                  |
| No-date plans                                        | 195 seasons: starter, Build to 5K, Build to 10K, Faster 5K, Keep fit × the same runners and days, 40 weeks                                                 | `sweep.test.ts` with `SWEEP_PART=nodate`                                                                |
| Lifting beside running                               | 100 seasons                                                                                                                                                | `hybrid.test.ts`                                                                                        |
| What setup and the race planner say                  | every distance × runner × runway                                                                                                                           | `planner.test.ts`                                                                                       |
| Paces                                                | every benchmark from 15:00 to 45:00 for 5K                                                                                                                 | `paces.test.ts`                                                                                         |
| Picked days, breaks, time limits, one answer changed | targeted                                                                                                                                                   | `days`, `breaks`, `breaks2`, `starter1`, `limits`, `sensitivity`, `equal`, `runsens`, `probe`, `layout` |

No season threw, and none broke the simulator's structural rules (nothing
before the plan, nothing after race day, a race-day card, the race resolved,
race week fresh).

## Errors and wrong plans

### R-A. A new runner who asks for 4 to 7 runs a week gets 3, for good

- The beginner block keeps the starter's slots "throughout"
  (`beginnerBlock` and `beginnerPlan`, `runScheduler.ts:1911-1918` and
  `:4279-4288`), and `starterRunSlots` (`starterPlan.ts:173-211`) takes at
  most 3. A rolling plan still has 3 runs in weeks 30 to 40.
- The profile's target stays at what was asked, and setup's reveal counts the
  week's run days (`Onboarding.tsx:1719`, and the week preview), so it says
  "5 runs a week" over a week of 3.
- The long run lands on Monday (the first of three spaced slots), not the
  weekend.

### R-D. A new runner on days next to each other gets one run a week

- `starterRunSlots` drops a day next to one it kept. Saturday and Sunday, or
  Monday and Tuesday, give one run a week on the starter, a 5K plan and Build
  to 5K; Friday, Saturday and Sunday give two. The 9-week starter takes 18.
- Setup says "Your week goes on the days you pick" and nothing else.

### R-C. A new runner on an ultra with 2 run days gets one run-walk a week

The ultra's week pairs Saturday and Sunday for the back-to-back, and R-D's
rule then drops one, for the whole build. On 3 days it is 2.

### R-B. The race planner says "Good runway" to plans that cannot prepare the person

- To a new runner: "Good runway" and "Full Base → Build → Taper → Race" for a
  marathon 12 to 20 weeks out whose long run reaches 45 to 85 minutes, and a
  100K 20 weeks out whose longest run is 60 minutes, beside a new-runner note
  that says the opposite. `raceGoalPlanner.ts`'s healthy status does not read
  the runner.
- A marathon with a 60-minute limit on the long run: "Good runway", a longest
  run of 10 km, no word that it falls short.
- A time limit under 30 minutes is dropped with nothing said (`isRunTimeLimits`
  takes 30 to 150).
- The 150-minute ceiling: a new runner's marathon peaks at 20 km even 56
  weeks out, and a 45-minute 5K runner's half at 12 km.

### R-E. A benchmark from a marathon or an ultra reads the runner 4 to 7 VDOT slow

- An effort counts as a benchmark from 2 km up with no ceiling
  (`benchmarkEfforts.ts:129-140`). When a marathon or ultra is the only effort
  in 90 days, it reads 4 to 7 VDOT under the runner's real fitness (445 of
  1,302 seasons).
- The run summary judges runs against the pending benchmark
  (`plannedRunVerdict.ts:129` reads `paceTableFromFitness`, which includes
  it; a deliberate split, `runPaces.ts:285-293`), so most easy runs read "too
  fast" (426 of 1,302 seasons), which feeds the easier-week nudge.

### R-F. A typed race time has no lower bound

A 5K typed as 3:00:00 is taken: VDOT 0.7 and an easy pace over 25 minutes a
km. `benchmarkFromRaceTime` checks only the upper bound (VDOT 90).

### R-G. With a starting point, a long run does its rung by minutes or by distance

- `runningClimb` (`runningBaseline.ts:293-298`) counts a long run as done if
  it reached the rung's minutes or its kilometres, and rungs are sized at the
  plan's pace. A 24 km run run slower than that pace "does" the 26 km rung,
  so after a missed week the long run after the next step-back goes 24 to
  28 km (`breaks2.test.ts` prints both traces).
- The path with no starting point fixed exactly this ("a slow 20 km has not
  run 22", `runScheduler.ts:3889-3891`) and goes 24 to 26.
- Rare on a clean season (2 of 744); it shows after missed weeks.

### R-H. An occasional runner on 5 to 7 days gets no faster running

Road race plans 12 to 24 weeks out, every session done, starting on a Monday:
plans with no tempo, intervals, fartlek, hills or time trial before race day.

| Run days | New     | Occasional | Regular |
| -------- | ------- | ---------- | ------- |
| 2        | 1 of 8  | 2 of 8     | 0 of 8  |
| 3        | 1 of 16 | 3 of 16    | 0 of 16 |
| 4        | 1 of 8  | 3 of 8     | 0 of 8  |
| 5        | 1 of 16 | 12 of 16   | 0 of 16 |
| 6        | 1 of 8  | 8 of 8     | 0 of 8  |
| 7        | 1 of 8  | 8 of 8     | 0 of 8  |

An occasional runner's 10K, 16 weeks, 5 days, is easy runs and a long run
from week 1 to race day; the same runner on 3 days gets a fartlek from week
4, then a tempo, intervals and a 5 km time trial in week 12. The
running-evidence check (its item 1) traces the cause to the stay-easy rule
in `fitWeekToRunningBaseline`.

### R-I. An ultra's back-to-back weekend jumps the week

Ultra plans 16 weeks out and more, full weeks only, against the largest of
the three weeks before: an occasional runner on 5 days goes over 15% in 20
of 21 plans, at most +60% (215 to 385 minutes, the week the back-to-back
enters, with the Saturday run 120 minutes beside a 135-minute long run).
Regular runners on 5 days: 13 of 21, at most +28%.

### R-J. After the race and its recovery, the plan is empty

The plan holds nothing after recovery until the person picks what is next.
The "Recovery complete" line is only on Train's Run tab
(`ProgrammeRunSection.tsx:1314`). A 5K runner on 7 days has 13 days with no
planned run.

## Not findings

- `not-counted` in the simulator: its injured runner runs half distance, and
  the 70% rule (`GENERAL_DISTANCE_RATIO`, `scheduledRunCompletion.ts:22`)
  rightly does not count it.
- `verdict-slow` (116 in 85 seasons, about 5% of tempos): a band verdict on
  the simulated runner's off days.

## Swept clean

- One or two weeks missed hold a rung and resume; four to six rebuild from
  10 to 12 km. Sensible.
- Picked days are honoured, a long run on a weekday included; a race on a
  day that is not a run day is added; the day before a race is easy 20.
- Pace tables rise with the benchmark with no reversal and match Daniels's.

## The design, one answer changed

Each pair held every other answer, 45 set-ups each (`sensitivity.test.ts`,
`equal.test.ts`, `runsens.test.ts`):

- Build muscle and Lose fat give the same lifting plan in 45 of 45
  (`roleTable.ts:78`; `volumeModel.ts:513` gives the same band). Get stronger
  and Support my running give the same lifting plan, even with a race: they
  differ only in Home's run-first order and the judgement band.
- Home gym and Minimal give the same plan in 45 of 45, and the pull-up bar
  answer changes nothing on a home gym.
- The nutrition phase changes nothing in training; age and height are not
  inputs. Bodyweight over 90 kg changes no load (90 and 120 kg give the same
  weights).
- Picking weekdays changes the lifts' order and which lift gets a third set.
- A beginner who picks Monday, Tuesday and Wednesday gets three full-body
  days in a row with no word.
- The default week for 3 lifts and 3 runs, set up on a Monday
  (`layout.test.ts`): Sunday rest, Monday a full-body Deadlift day, runs on
  Tuesday and Wednesday, full-body Posterior and Squat days on Thursday and
  Friday, the long run on Saturday. Two runs and two full-body lifts back to
  back, and a full-body day with leg sets on the long run's eve while Sunday
  is free. With 4 lifts and 3 runs the Lower (deadlift) day is the Sunday
  after the long run. Eng1 call 1, deferred past launch.
