# The running engine against the evidence (30 November 2026)

Task: measure what the running engine prescribes, number by number, hold each
running decision (locked or not) against the evidence, and rank what to change.

## How this was measured

- 834 seasons run through the real plan code by the simulator
  ([`harnesses/runev/measure.test.ts.txt`](harnesses/runev/), whose output,
  `runev-measure.json`, was not kept): 7 race distances x 3 runners x 2 to 7 run days x 6 horizons
  (4, 8, 12, 16, 20, 30 weeks), 4 rolling goals x 3 runners x 6 day counts
  (40 weeks), and the starter goal. 0 threw.
- The three runners: new (VDOT 26, no running), occasional (VDOT 34, 60 minutes
  a week), regular (VDOT 44, 200 minutes a week). Every run done as planned,
  one seed. Missed weeks, breaks and typed paces come from the parent's sweep
  (1,302 race seasons, 195 with no date), folded in below and marked "parent".
- Evidence: `docs/training-engine-2026-10/running-evidence.md` (sections 2, 3,
  4.1 to 4.6, 4.15, 4.16, 5.3, 5.18 to 5.20, 8 and Appendix A read in full),
  `decisions.md` Part 2 (R1 to R25), the lock rows Run17, Run20, Run22 to
  Run24, Eng1 calls 10 to 19, and web searches on 30 November 2026. The web
  tool returned search summaries only, never a paper's full text; each web
  claim below says so.
- Verdicts: SUPPORTED, DEFENSIBLE HEURISTIC, WEAK, CONTRADICTED, UNTESTABLE
  HERE. "Reopens" names the lock a change would touch.

## Ranked findings

### 1. An occasional runner who picks 5 to 7 run days gets no faster running and no time trial for the whole plan

- Decision: the plan starts from the runner's own week and stays easy while
  that climb is under the plan's week (decisions R5/R6, answered 1 November;
  Run24 (2); the rule in `fitWeekToRunningBaseline`).
- Measured: on 16 and 20 week road plans, an occasional runner never holds a
  tempo or intervals session in 27 of 48 plans. On 5 and 7 days the share of
  minutes above easy is 0% for the whole build, with no strides and no time
  trial. Printed: 10K, 16 weeks, 5 days is `easy` runs and a long run from
  week 1 to race day (60 to 236 minutes a week). The same runner on 3 days
  gets quality from week 8, and a new runner on the same answers gets a
  fartlek in week 10, then hills, a 5 km time trial, 4 x 1 km, tempo 20 and
  cruise intervals. So more run days means less quality, and a person with
  some running gets less than a person with none.
- Why it matters: with no time trial the runner never gets first paces
  (Eng1 call 11 rests on the week-2 trial), so every later pace feature is
  dark for them. "I run a bit" is likely the largest setup group.
- Evidence: novices hold structured quality back 4 to 6 weeks and strides are
  allowed from the start (running-evidence 5.20, CONVENTION). Nothing supports
  16 to 20 weeks with none for someone already running. No distribution beats
  another in recreational runners (Festa 2020, Munoz 2014; web search agrees:
  Oliveira 2024 finds a polarized edge on VO2peak only), so the fault is the
  zero, not the mix. Every adaptive competitor anchors a pace at the start
  (Runna from a recent time, web; Garmin Coach's benchmark run, memory only).
- Verdict: CONTRADICTED by the engine's own rules for a new runner and by
  Run24 (4) and (5).
- Change: the stay-easy rule drops tempo and intervals only. Strides and the
  week-2 time trial stay, and the rule ends on a clock (for example once the
  long run reaches 8 km or after 6 weeks), not when the climb meets a plan
  week that grows with the run days. Expected: these 27 plans get first paces
  by week 2 to 3 and one session a week from about week 7.
- Confidence: high on the measurement; medium on the cause (read in the code,
  not instrumented).
- Reopens: decisions R5/R6 (1 November answer), Run24 (2).

### 2. The long run climbs in fixed 2 km steps, so a third of new and occasional runners' long runs are spikes

- Decision: rungs every 2 km from 6 to 32, one rung a week (Run23, Run24 (6)).
- Measured, run distance against the longest run of the last 30 days
  (Frandsen's exposure), road plans of 12 weeks or more: over 1.10 in 34% of a
  new runner's long runs (most 1.70), 28% of an occasional runner's (most
  1.50), 13% of a regular runner's (most 1.20). Spike runs in one 16 to 20
  week plan, median: occasional half or marathon 9, new runner 4, regular 4.
  Rolling plans: 9%, 6% and 0% of long runs. The cause is arithmetic: 6 to
  8 km is +33%, 12 to 14 is +17%, 20 to 22 is +10%.
- Evidence: Frandsen 2025 (5,205 runners, 588,071 sessions; web search
  confirms the design): a run more than 10% longer than the longest of the
  last 30 days carried a 64% higher injury rate, and the week-to-week change
  did not. MODERATE: one cohort, experienced Garmin users, self-reported
  injury, no novice group, and no trial shows that smaller steps prevent
  injuries. The owner removed the "+10% safe cap" line on 28 November because
  the plan passed it in about half its long runs: the plan was not changed.
- Verdict: WEAK. It is the one place where the best injury evidence there is
  points at a number the engine sets.
- Change: steps of about 10% under 20 km (6, 7, 8, 9, 10, 11, 12, 13, 14.5,
  16, 17.5, 19, 21, then 2 km steps), and the first long run no more than 10%
  over the runner's longest in the last 30 days. Cost: 6 to 20 km takes about
  4 weeks longer, so short plans peak lower, which setup must say (item 6).
  Expected: spike runs per plan from 4 to 9 down to 0 to 2.
- Confidence: high on the measurement, medium on the benefit.
- Reopens: Run23, Run24 (6), decisions R7 (the handoff's bar on a universal
  10% rule: this changes the ladder's shape, not a cap shown to anyone).

### 3. A benchmark worked out from a marathon or an ultra reads the runner 4 to 7 VDOT slow, and the unconfirmed one judges their runs

- Decision: any race or time trial of 2 km or more can set the benchmark
  (Pgm8 R1 (a)); a pending benchmark is used at once on measurement surfaces
  (RUN-EV-08).
- Measured (parent): derived-low in 445 of 1,302 seasons, and the run summary
  saying "too fast" on most easy runs in 426. No upper distance on the effort
  (`benchmarkEfforts.ts` 129 to 140).
- Evidence: Vickers and Vertosick 2016 (web search confirms: Riegel is
  calibrated to the half and at least 10 minutes too fast at the marathon for
  half of recreational runners). Read backwards, a marathon time understates
  5K fitness by the same margin. Critical speed is set from efforts of 2 to
  15 minutes (running-evidence 5.19).
- Verdict: CONTRADICTED.
- Change: work a benchmark out only from efforts up to the half marathon, or
  correct a longer one by the mileage model the Analytics card already uses;
  and do not judge a run against a benchmark the person has not accepted.
  Expected: the "too fast" verdict leaves about a third of race seasons.
- Confidence: high.
- Reopens: Pgm8 R1, RUN-EV-08's measurement tier.

### 4. A new runner is held to 3 runs a week for ever, and some get one run a week

- Decision: a block begun as a new runner keeps its spaced week throughout
  (Run20 (5), Run24 (8)); spaced means no two days in a row.
- Measured: a new runner asking for 4 to 7 days gets 3 on every plan,
  with no end on a rolling plan (still 3 at week 40). Usual days that touch
  (Saturday and Sunday) give one run a week on the starter goal, the 5K plan
  and Build to 5K, and the starter goal then takes 18 weeks, not 9. A new
  runner with an ultra on 2 days gets one run a week for the whole build.
  Setup's reveal says "5 runs a week" over a week of 3, and the long run
  lands on Monday (parent).
- Evidence: Couch to 5K is 3 runs a week with rest days between (CONVENTION);
  novices are injured at 17.8 per 1,000 hours against 7.7 (Videbaek 2015).
  Web search found no trial of 2 against 3 days and reviews call frequency
  evidence conflicting. Runna lists days a week as an input for every plan
  (web).
- Verdict: 3 a week through run-walk is a DEFENSIBLE HEURISTIC. Keeping it
  for ever is WEAK. One run a week is CONTRADICTED by every source, and the
  copy is wrong.
- Change: the cap lifts in steps once continuous runs reach 40 minutes (a
  fourth day, then one more every 4 weeks); touching days keep both runs,
  easy; setup states the real count and asks for a third day when the days
  touch.
- Confidence: high on the measurement.
- Reopens: Run20 (5), Run24 (8).

### 5. A marathon's race-day splits and its "predicted" time are a straight Riegel number

- Decision: the prediction the plan trains to is Riegel (exponent 1.06) off
  the benchmark (`racePrediction.ts`, `raceDayPlan.ts`, setup's reveal). Only
  the Analytics card shows a range (decisions R24 held the rest back).
- Measured: a 22:00 5K gives a 3:31:00 marathon. The mileage model already in
  the code (`marathonDurabilityRange`, Vickers Model 1) gives 3:49 at 40 km a
  week and 3:42 at 65 km (computed here). The app's own 4-day marathon plan
  peaks near 60 km a week, so its runners sit where the gap is 10 to 18
  minutes. With no goal time, or a long-shot one, race day is paced from the
  fast number.
- Evidence: Vickers and Vertosick 2016, as above. MODERATE (a self-selected
  survey of 2,303).
- Verdict: CONTRADICTED at the marathon; SUPPORTED to the half.
- Change: pace a marathon (and an ultra) from the mileage-adjusted time, show
  the range wherever the prediction shows, and judge "Tropos predicted"
  against the range. Expected: fewer blow-ups after 30 km for the half of
  runners the fast number is wrong for.
- Confidence: high on the evidence; the size for one person is uncertain.
- Reopens: decisions R24, the handoff's "no new source-derived predictor"
  (the model is already adopted on one card).

### 6. Setup says "Good runway" to plans that cannot prepare the person

- Decision: Run24 (7): setup leads with the honest sentence.
- Measured: a new runner's marathon plan peaks at 6 km at 12 weeks, 10 km at
  16, 14 km (108 minutes) at 20 and 20 km at 30; a half at 16 weeks peaks at
  10 km. Setup still says "Good runway" and "Full Base, Build, Taper, Race"
  beside the note that contradicts it (parent). A time limit outside 30 to
  150 minutes is dropped without a word, and a marathon with a 60 minute
  long-run cap is told "Your longest run will be 10 km" with no warning.
- Evidence: Doherty 2020 (web search confirms the meta-regression: more weekly
  distance and a longer longest run go with faster marathons, R2 0.38 to 0.81
  across cohorts, confounded). Runna's 16 week "beginner" marathon sample on
  3 runs appears to peak near 32 km (web; the PDF text was garbled, so
  approximate) but starts from someone who already runs 9 km.
- Verdict: CONTRADICTED against the app's own lock.
- Change: one rule sets the headline: when the plan's longest run is under
  half the race, the headline is the honest sentence and "Good runway" cannot
  show. A refused time limit says so.
- Confidence: high.
- Reopens: none; Run24 (7) is not met.

### 7. A session's hard minutes are not sized to the runner's week or speed

- Decision: sessions climb a ladder by sessions held (Run20 (4), Run24 (5)).
- Measured: a tempo or interval session's hard minutes are more than 10% of
  the week in 81% of a new runner's tempos (median 15%, most 34%) and 88 to
  95% of anyone's on 2 days; under 10% only at 6 to 7 days. A new runner's
  4 x 1 km takes up to 25.5 minutes at interval effort (over 6 minutes a
  rep), 6 x 1 km up to 34, and the 5 km time trial 24 to 32 minutes all out,
  in weeks of 123 to 240 minutes, 10 to 12 weeks after run-walk.
- Evidence: Daniels caps threshold at 10% of the week, intervals at 8% and
  reps at 5 minutes (CONVENTION, one coach). No trial, and none in beginners.
- Verdict: DEFENSIBLE for a regular runner; WEAK for a new or slow one.
- Change: when a kilometre rep would take over 5 minutes, use the time-based
  sessions the library already has (6 x 2, 5 x 3, 4 x 4 minutes); cap a
  session's hard minutes near 12% of the week's; a block begun as a new
  runner uses the 3 km trial.
- Confidence: medium.
- Reopens: Run20 (4), Run24 (5), Run24 (8).

### 8. An ultra's back-to-back weekend escapes the two rules meant to hold it

- Decision: a week rises at most 15% over the last that was not a step-back
  (Run24 (6)); the Saturday run is at most 60% of Sunday's (Run26, Run27).
- Measured: occasional runner, 50K, 16 weeks, 6 days: 215 minutes, then 345
  (+60%) the week the back-to-back enters, 105 minutes on Saturday beside a
  120 minute long run (88%). Regular runner, 50K, 5 days: 300 to 375 (+25%).
  In back-to-back weeks the weekend is a median 74% of the week. Over 15% in
  34% of an occasional ultra runner's weeks and 7% of a regular's. The
  starting-point fit holds the long run down and leaves the Saturday run at
  the plan's size, and the cap can only shorten easy runs.
- Evidence: back-to-backs are CONVENTION (Powell); no trial. The 15% has no
  evidence either (Buist 2008 null; Frandsen found no weekly signal).
- Verdict: the convention is DEFENSIBLE; the engine breaks its own two rules.
  Launch check 11's "an ultra plan's week grows by 15% at most" is true only
  for a plan with no starting point.
- Change: size the Saturday run from the long run the week really holds, and
  bring it in at half size the first time.
- Confidence: medium. Minutes are at the simulated runner's pace and my
  step-back test (a week under 92% of the one before) is a proxy.
- Reopens: Run24 (6), Run26 (2), Run27.

### 9. With a starting point, a long run "does" a rung by minutes or by distance

- Measured (parent): a slow 24 km counts as the 26 km rung, so after a missed
  week the long run goes 24 to 28 km; the path with no starting point counts
  distance only and gives 26 (`runningBaseline.ts` 293 to 298).
- Evidence: Frandsen's exposure is distance. Verdict: CONTRADICTED, and by
  the app's other path. Change: distance only on both. Confidence: high.
  Reopens: Eng1 call 13 (one climb rule), which this defect breaks.

### 10. Race week has no faster running

- Measured: race week is easy 20s on each run day (3 to 4 runs), nothing
  else, in every plan. The last taper week holds a sharpener in about 60%.
- Evidence: Bosquet 2007 (web search confirms): cut volume 41 to 60%, keep
  intensity and frequency. The plan keeps frequency and drops intensity.
- Verdict: WEAK on intensity, SUPPORTED on frequency.
- Change: one race-week run carries 4 to 6 strides or 3 x 1 minute at race
  pace, 2 to 3 days out. Expected effect: small. Confidence: medium.
- Reopens: Run24 (10), compatibly.

### 11. The 5K taper is lighter than the evidence's band; the others sit in it

- Measured (share of the last build weeks' minutes): 5K one week at 63 to
  68%; 10K one week at 58%; half two weeks at 68%, then 50%; marathon three
  weeks at 78%, 67%, 46%; ultras three weeks at 68%, 57%, 35%. Runs a week
  kept at 100%.
- Evidence: Bosquet's 41 to 60% cut over about two weeks; Smyth and Lawlor
  2021 (web confirms: a strict 3 week taper 2.6% faster than a minimal one,
  158,117 Strava runners, observational).
- Verdict: marathon and half SUPPORTED; 10K at the band's edge; 5K's 32 to
  37% cut is under it (DEFENSIBLE: one week, low volume). The parent's 47
  taper-cut flags were mostly 10K. Change: none needed; optionally 55% for
  the 5K week. Reopens: Run22 (optional).

### 12. After a race and its recovery the plan is empty

- Measured: recovery is 7 days for a 5K, 14 for a 10K, 21 for a half, 28 for
  a marathon and a 50K, 35 for 50 miles and 100K; no runs in the week after a
  marathon; then nothing until the person finds "What's next?" (parent). A
  5 km time trial inside a plan gets no recovery, but a 5K race gets 7 days.
- Evidence: return ramps are CONVENTION. Web search: muscle-damage markers
  stay raised about a week, and no trial compares return schedules.
- Verdict: the lengths are DEFENSIBLE HEURISTICS, UNTESTABLE HERE. The empty
  plan is a product gap. Change: recovery rolls into Keep fit by default.
- Reopens: Run24 (3).

### 13. The 15% weekly cap is not held for the runners building from little, and has no evidence behind it

- Measured, against the last week that was not a step-back: over 15% in 25%
  of an occasional runner's weeks (most +50%; 60, 80, 100 minutes is +33%
  then +25%), 14% of a new runner's, 2% of a regular's.
- Evidence: Buist 2008 null; Frandsen no weekly signal; Nielsen 2014 over 30%
  across two weeks, not significant. Verdict: the cap is a DEFENSIBLE
  HEURISTIC not applied after the starting-point fit; R15's "Kept" is
  SUPPORTED. Change: none to the plan; stop claiming the cap where it does
  not hold. Reopens: Run24 (6) wording only.

### 14. Long-run share of the week (R16) and the long-run ceiling (Run17, Run24 (1))

- Measured: the long run is a median 65% of a 2-day week, 47% of 3 days, 38%
  of 4, 32% of 7. Peak long run, 4 days: regular marathoner 30 km (172
  minutes) from 20 weeks, 28 km at 16; occasional 24 km (157 minutes) at 20
  weeks; half 20 km; 10K 12 to 14 km; 5K 8 to 12 km; 50K 180 to 210 minutes,
  100K 240 to 285.
- Evidence: Daniels' 25 to 30% is one coach's rule; nothing ties the share to
  injury; a cap by time is the handoff's own choice. Doherty: a longer
  longest run goes with a faster marathon (confounded).
- Verdict: both DEFENSIBLE HEURISTICS; R16 and Run24 (1) kept is right.
  Change: on 2 or 3 days, a marathon or ultra says plainly that the long run
  is most of the week.

### 15. Smaller items

- A typed race time has no lower bound: a 5K in 3:00:00 is accepted (parent).
  Defect. Refuse under about VDOT 15.
- A regular runner (200 minutes a week) on 3 days peaks at 168 minutes on a
  5K plan and 226 on a half; under-dose in 178 of 1,302 seasons (parent).
  DEFENSIBLE (the person chose the days), but F15's open half: let easy runs
  reach 60 to 70 minutes on 3 and 4 days too. Reopens Run24 (2).
- Step-backs every fourth week, long run 4 to 6 km shorter: CONVENTION (every
  3 to 4 weeks). For someone building from 60 minutes a week a quarter of the
  weeks go backwards (100 back to 100 at week 5), with no evidence it helps.
  WEAK there: skip step-backs under about 150 minutes a week.
- Strides once a week (R19 kept): convention is 2 to 3 easy days. UNTESTABLE.
- The 70% rule for a run counting and the 95% rule for a rung: heuristics,
  UNTESTABLE HERE; they disagree with each other, which item 9 resolves.
- Heat: the temperature plus dew point table is a coach's rule of thumb,
  labelled as one; the direction is supported (Ely 2007). DEFENSIBLE.

## What the evidence says the engine gets right

- The taper keeps the number of runs and steps down 46 to 78% with a reduced
  long run for the half and marathon: Bosquet's shape, and Smyth and Lawlor's
  3 weeks for the marathon.
- The run-walk ladder is Couch to 5K's (1 minute on, 90 seconds off x 8, to
  20 then 30 minutes non-stop in 9 stages), with no pace.
- A new runner gets no tempo or intervals before week 10 and a 40 minute run:
  inside the 4 to 6 week convention, on the careful side.
- Where quality exists, 85 to 91% of minutes are easy and there are 1 to 2
  sessions a week plus the long run, with an easy day kept (Run18).
- Threshold, interval and repetition paces match Daniels within a few seconds
  a km (VDOT 40: T 5:05 to 5:11 against 5:06; I 4:36 to 4:42 against 4:41).
- Time trials about every 5 weeks sit inside the 4 to 8 week convention, and
  nothing changes a pace without a tap.
- The weekly percentage is not treated as an injury signal (R15), and no
  acute:chronic ratio is used: both match Frandsen and Buist.
- The long run is capped by time at the runner's own pace, not by a share or
  a universal distance.
- A regular runner's plan is nearly spike-free: 2.5% of runs over 1.10, none
  over 1.30, and none on a rolling plan.
- The Analytics marathon range already uses Vickers' mileage model.
- Breaks are handled on the careful side (a rung held for 1 to 2 missed
  weeks, the long run rebuilt after 4 to 6), and effort words stand in when
  no pace is known.
- 834 seasons here and 1,497 in the parent's sweep ran without a crash.

## What could not be checked

- No paper's full text was reached today: web search gave summaries only.
  The Frandsen 1 to 10% band is reported differently by the BJSM blog (a
  raised risk) and the evidence file's full-text reading (1.19, not
  significant); I used the file's.
- Injuries and race times cannot be simulated honestly: the runner model has
  no validated injury hazard, so every "expected effect" on injury is an
  argument from Frandsen, not a measurement.
- Competitors: Runna's beginner plans (walk-runs first, a separate long-run
  progression, days a week as an input) and Garmin Coach's adapting plans and
  confidence score are from web search. Garmin's benchmark run, Nike Run
  Club's and TrainingPeaks' fixed plans and Strava's are memory only and not
  used for any verdict.
- Not re-read in this pass: running-evidence sections 4.7 to 4.14, 4.17, 6, 7
  and 9, `measuring-r17.md` (taken from decisions R17's summary) and the two
  handoffs beyond their ledger rows. Lock rows Run9 to Run16, Run18, Run19,
  Run21, Run25 to Run30 and Pgm6 were read by title only: none sets a
  training number measured here.
- The cause of item 1 was read in the code, not proved by switching it off.
- One seed, three runner types, full adherence in my sweep; trail climb,
  hybrid weeks with lifting, and the screens' wording were not measured by me.
- Powell's ultra numbers and Hadley's heat table were not checked at source.
