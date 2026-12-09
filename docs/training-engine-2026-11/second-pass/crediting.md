# Credit and the week's counts: what was tested and what was found (30 November 2026)

Area: how a saved session is credited to the plan (the run claim map, a lift's
completion), and every count of the week that reads it (Home, Train, the
streak, the review, the league, the server's copies). Research only: no
tracked file edited, no git. Line numbers are at the working tree's HEAD
(1b5f079) and drift.

Severity: A = wrong data stored, or could hurt; B = a wrong or confusing plan
or figure; C = an improvement. "Reproduced" = a harness prints it; "read only"
= from the code. Not re-reported: anything in
`docs/training-engine-2026-11/README.md` (a mid-week days change dropping done
marks is its item 12), nor the three fixes in open PRs.

## How it was tested

Harnesses: `harnesses/credit/` beside this file, each a `.ts.txt`. To run one,
copy it with `capture.ts.txt` back under `src/__scratch__/credit/` without the
`.txt` and run `npx vitest run src/__scratch__/credit/<file> --reporter=verbose --silent=false`.

- `capture.ts`: every morning and evening of a simulated season
  (`simulateLiftSeason`'s `observeDay`): the plan, the profile, the saved
  workouts and runs, and Home's claim map as the app computes it.
  `savedRun()` builds a run in `SavedRun`'s shape (`parseSavedRun`'s fields).
- Seasons swept: the 13 run personas and 2 ultra personas (`RUN_PERSONAS`,
  `ULTRA_PERSONAS`, 1,210 distinct planned run days), and for the league the 16
  lift personas too (3,997 evenings, 544 person-weeks).
- What reads the claim: `claimableRuns` + `claimMapFor` (Home's and Train's
  claim map), `layOutWeek` (the strip and day card), `trainingWeek` (every
  count), `computePlanMetadata` (the run page), the server's
  `leaguePlanned`, `weekTally`, `raceReconciliation`, the streak's
  `computeStreakSpan` + `plannedRestDays`, `nextRunWeek` (the starter), and
  `commitWorkoutCompletion` through the offline queue against the one Firestore
  fake (ADR-0009).

Limits. The simulator's runner always starts a planned run from its own slot,
on its day, at full length, so every case of a run done otherwise is made by
editing the saved runs of a real simulated evening and recomputing. Whether
real people do each of these, and how often, is not known; the counts below
are "of the cases where it could happen". Manual marks are not in the
simulator.

## Findings, most serious first

### C1 (B, reproduced): 84% of planned runs are filled by any run of 30 seconds and 50 metres

- Repro: `claims.test.ts` (a). On the morning of every planned run not yet
  done, add a 0.4 km, 3-minute run on that day, started from the slot (its
  session type). It fills the slot in 1,012 of 1,012 easy, tempo, interval
  and time-based long runs (`long_time_120` for the trail 50K, run-walk,
  back-to-backs). It fills none of the 185 distance long runs
  (`long_10k` and the like). Started as a free run, it still fills every easy
  and time-based long run (803 of 803).
- What Home then says: the run card reads "Completed" and loses its Start
  (`RunCTACard.tsx:112-113`, "A finished or skipped run has no Start"); the
  strip and Train show it done. A warm-up jog to the gym, a run started by
  mistake and saved, or the first 3 minutes of a session the app closed on,
  each ends the day's 120-minute long run.
- Same cause, the other way round (`claims2.test.ts` (f)): a 1.5 km jog saved
  three hours before the day's long run takes the long run's slot in 32 of
  189 long-run days (all the time-based ones), and the 20 km long run shows as
  an extra. Within a day the earliest save claims first
  (`compareSavedRuns`, `scheduledRunCompletion.ts:229-243`).
- Expected: a run fills a planned run only when it did a fair share of it.
  The rule's own 70% (`GENERAL_DISTANCE_RATIO`) has nothing to apply to: the
  catalogue gives a distance only to `long_Nk` and races
  (`runClaims.ts:116-125` reads `targetDistanceKm`), and every other template
  has only `estimatedDuration`. A minutes check (70% of `estimatedDuration`,
  or of the run-walk's total) would hold the same rule.
- Cause: `scheduledRunCompletion.ts:145-149` (the distance gate runs only when
  `plannedDistance > 0`), `runClaims.ts:136-143`; for quality slots
  `scheduledRunCompletion.ts:195-196` (a run started as a quality session fills
  it at any length).
- Lock: PR-J-Q1 P2 (70%) and P29 ("Planned distance ≤ 0 (unconfigured slot)
  falls back to date + template-bucket"). P29 was written for an unconfigured
  slot. Since the catalogue moved to minutes, it is the rule for 84% of
  planned runs. Worth its own row.

### C2 (B, reproduced): a run done the day before its planned day is "missed" on the strip and counted on Home, and Mark as done then counts it twice

- Repro: `claims.test.ts` (b)(c). Take each planned run that was done, and move
  the run that filled it to the day before, where nothing was planned or run,
  in the same week.
  - The slot loses its run in 619 of 619 cases (no day-early credit).
  - Read the next morning (479 cases in the same week): the strip shows the
    planned run "missed", while the week's count already includes the run.
    Home: "1 of 2 runs", and a red missed lane on the day after.
  - The day's sheet offers "Mark as done" on that missed run
    (`DayActionContent.tsx:577-621`). Tapping it counts the run a second time
    in 479 of 479 cases: couch-to-5k "1 of 3" becomes "2 of 3", or "2 of 3"
    becomes "3 of 3", for one run.
- Same split, other triggers (`edges.test.ts`): a tempo run at easy pace as a
  free run (strip: "missed" plus an extra on the same day; Home "3 of 3"); a
  15 km long run saved in two parts of 9 and 6 km (strip: "missed" plus two
  extras; Home "4 of 3").
- Expected: the strip and the count agree about a run. Either the count reads
  the claim map, or the strip calls a run done on the day before "done
  Wednesday" (as it already says "done Thursday" for a run done a day late,
  `layOutWeek.ts` `doneOn`). A hand mark on a slot whose run is in the week
  should not add a session.
- Cause: the claim map allows the planned day or the day after
  (`scheduledRunCompletion.ts:298-311`); the count counts every run that counts
  in the week (`trainingWeek.ts:183-202`) and adds a hand mark when the mark's
  own date has no run (`runsDoneByHand`, `trainingWeek.ts:207-219`).
- Lock: PR-J-Q1 P1 ("NEVER day-early, prevents Mon-pulling-Tue pre-emption")
  covers the claim. Neither P1 nor TrainWk1 Q43 (counts stay as they are)
  covers the count disagreeing with the strip or the double count. The
  `layOutWeek.ts` header pins one "drawn twice, counted once" case and not this
  one.
- Note (`probe1.test.ts`): only 37 of 369 Monday mornings still hold last
  week's run days, so the day-late rule never lets a Monday run fill Sunday's
  long run in practice. The rollover has replaced it.

### C3 (B, reproduced): a planned run started from its own card on another day fills a different run, or none

- Repro: `claims2.test.ts` (d). On a morning, open tomorrow's or yesterday's
  planned run from Train's Run tab ("View run", `ProgrammeRunSection.tsx`
  around 1955-1963) and start it. The run page pins the slot
  (`runPlanMetadata.ts:355-372`, branch 1: `scheduledRunId` is the other day's,
  `offPlan: false`) and the run is saved with it (`runCompletion.ts:235`).
  Over 1,182 such starts:
  - 67 fill the slot they were started from (yesterday's, by the day-late
    rule, on a day with nothing planned);
  - 405 fill today's planned run instead: sub-3-30 runs Tuesday's
    `easy_40_strides` on Monday from its card. Monday's `easy_40` reads done,
    and Tuesday's still reads planned on Tuesday, so the app offers the
    session that was already run;
  - 710 fill nothing and show as extras.
- Expected: a run started from a slot's own card fills that slot.
- Cause: the claim map matches by date only and never reads the
  `scheduledRunId` the run carries (`scheduledRunCompletion.ts:298-311`). The
  comment at `ProgrammeRunSection.tsx:1960-1961` says the URL makes "the run
  fulfil this exact planned slot (claim-map binding)". No such binding exists.
- Lock: PR-J-Q1 P1 (no day-early) by its letter, and its note to "recompute
  the link at click time from (runDay.date, runDay.templateId)". P1's reason
  was inference ("pre-emption"). A run the person started from that slot is
  not an inference. The lock did not consider this case.

### C4 (B, reproduced): a race run measured at 70 to 95% of the race is ticked by the app and recorded as a no-show by the server, with no recovery

- Repro: `race.test.ts`, all 12 race personas (5K to 100K), the race run as
  saved but at 90% and at 94% of its distance (a phone that died at 40 km, or
  GPS that read the city short):
  - the client fills race day (70% rule plus the race short-circuit,
    `scheduledRunCompletion.ts:145-149, 181-187`);
  - the server's recovery entry refuses it (`raceReconciliation.js:371`,
    `raceDayCompletion.js:47, 163`: 95%);
  - the daily sweep writes `race_no_show` (`raceReconciliation.js:117`);
  - after the sweep the strip still says "done" (`layOutWeek.ts:638-658` puts
    done before not-recorded). 12 of 12, at both shares.
- What follows (`raceafter.test.ts`, the server's two rules given the run at
  90%, everything else the simulator's own). A full-length race gives
  recovery weeks: sub-3-30 gets Easy 20, then 4 runs and 90 minutes, then 160,
  then 200; the hybrid gets 20, 80, 140. At 90% each gets four empty weeks,
  and free running from race+15 (the no-show's auto-exit). The race the person
  ran is stored as not run, and nothing they can do changes it: Mark as done
  is refused on a race.
- Expected: one answer for the race day. Either the server takes the same
  run the app ticks (and the recovery that follows), or the app does not tick
  a race the server will record as not run.
- Lock: PR-J-Q1 P4 (≥95%) and `raceDayCompletion.js`'s header ("a deliberate
  non-mirror … the client only draws a tick"). The lock chose 95% to keep a
  DNF from entering recovery. It does not weigh a finished race measured
  short, or the tick it leaves on the screen.

### C5 (B, reproduced): moving a session by a day breaks the streak, while the week calls nothing missed

- Repro: `streak.test.ts`.
  - A three-day lifter (Mon, Wed, Fri) who logs no food, three weeks on their
    days, then a week with each lift a day later (Tue, Thu, Sat). The week
    shows "3 of 3"; every day reads done or rest; no day reads missed. The
    streak on Saturday is 3, against 27 had the lifts been on their days.
  - A runner (Tue, Thu, Sun) who runs Thursday's run on Wednesday and Sunday's
    long run on Saturday: 28 against 3 the next morning.
- Expected: a session done on another day of its week, which the week calls
  done, does not spend the streak's one forgiven day in seven.
- Cause: a rest day is read from the planned day's weekday (lifts) or date
  (runs) (`restDays.ts:68-96`); a planned day with no log spends the grace,
  and a second within 7 days ends the streak (`useStreaks.tsx` around 483-495,
  `GRACE_MIN_SPACING_DAYS = 7`). The streak never reads where a lift slid.
- Lock: App1 Q32 ("a missed planned session is still the one forgiven day in
  seven") and TrainWk1 call 1 ("lifts … slide forward by themselves … never
  lost or 'missed'") were both answered on 13 November 2026. The streak
  follows the first. Logging food on those days keeps the streak, so the
  people affected are those who log training only.

### C6 (B, reproduced): the weekly review loses last week's planned runs and its runs marked done by hand

- Repro: `claims2.test.ts` (g). The same week counted on Sunday evening (Home)
  and on Monday morning (the review, which counts last week with the plan as
  it stands after the rollover, `useWeeklyReview.ts:455-470`). Planned runs
  differ in 295 of 308 weeks: Sunday "2 of 3 runs", the review "2 runs". Lifts
  keep "of 3", so the review's two lines differ in form. Read only: a run
  marked done by hand last week, with no run behind it, is not counted on
  Monday, since `runsDoneByHand` needs the planned day (`trainingWeek.ts:207-219`).
- Cause: planned runs are resolved from `programState.runDays`
  (`trainingWeek.ts:163-181`), which Monday's rollover replaced with the new
  week's. Only 37 of 369 Monday mornings still hold last week's.
- Expected: the review says what Home said on Sunday. Last week's run days
  and hand marks would need to be kept in `weekHistory`, or passed in.
- Lock: none found. App1 Q14 ("every weekly count comes from one module")
  holds, but the inputs differ.

### C7 (B, reproduced): after a race plan ends, the league scores a hybrid against runs the plan does not hold

- Repro: `league.test.ts` (h)(i). For every evening, the league's planned count
  (`leaguePlanned.js`) against Home's on the same state and day. They differ
  on 91 of 3,997 evenings, all one case: a hybrid (and the trail 50K) after
  its race and recovery, with lifts planned and no run days written. Home:
  "3 of 3 sessions this week". League: 3 of 7, which is 43 points (2 of 5 for
  the 2+3 hybrids). It happens in every such week (13 person-weeks), and the
  stored figure stands at settlement.
- Cause: a week with no run days is scored with the weekly run target
  (`leaguePlanned.js:308`); Home counts runs done-only for such a week
  (`homeHero.ts:449`).
- Expected: the same week's "of" in both places. This is the first audit's
  item 25 (an empty plan after recovery) reaching the league: the person is
  scored for runs nothing asked of them.
- Lock: the league's free-runner rule (owner's brief, 3 November 2026: "a
  free runner's runs are their weekly target") and Run9a (a free runner's week
  is done-only). Each is a lock. Together they put the person in two places at
  once.

### C8 (B, reproduced): a starter's stage moves on for runs saved anyway

- Repro: `starter.test.ts`, a starter plan's first Sunday, with the week's
  runs replaced by two 20-second runs the finish screen called invalid and
  the person saved anyway. Home: "0 of 3", no planned run filled. The rollover
  moves stage 1 to 2 (run-walk 1 to run-walk 2). With no runs, the stage holds.
- Cause: `runDaysOf` (`weekRollover.ts:401-403`) takes every recent run's day.
  It drops none for `isInvalid` or `savedAnyway`, which `datedRuns` carries
  for this purpose (`fetchRecentLayoff.ts`). Every other reader drops them
  (`isVolumeEligible`).
- Expected: the runs that move a stage on are runs that count.
- Lock: `starterPlan.ts:36-38` (a run outside the plan counts too, one credit
  per day) covers extras. It does not cover invalid runs. Two 1-minute valid
  runs moving the stage on is within that lock, and within C1.

### C9 (A, rare; reproduced at the transaction, trigger read only): a lift saved offline lands on the next week's lift

- Repro: `replay.test.ts`, through the offline queue and `commitWorkoutCompletion`
  on the Firestore fake. The person's one lift of a week is saved offline on
  Sunday. The week then rolls without it, so it was untrained and keeps its
  number (`programEngine.ts:3347-3362`). The replay then marks the new week's
  "Upper — Chest & Back" done with Sunday's session (week 2026-03-09 #1 to
  2026-03-16 #1, same day identity), and applies its progression there.
- What that stores: this week's lift is done before the week began (Home's
  `doneOffWeek`) and is not offered; last week is archived as untrained, so the
  lighter week comes a week late.
- When the week can roll first (read only): a replay that failed is marked
  `failed`, waits on the person's Retry, and does not hold the rollover
  (`offlineQueue.ts:285-292`). Or the week rolls on another device first.
- Cause: the replay's guard is week number, block and day identity
  (`workoutCompletion.ts:218-223`). A held week number repeats all three.
- Expected: a replay lands only on the calendar week it was saved for
  (`liftWeekKey` in the context), as `offlineQueue.ts:282-286` says it should.
- Lock: none. The comment there accepts a lost progression when the week has
  moved on, not a mark on the wrong week.

### C10 (C, reproduced): one run saved twice counts twice everywhere

- Repro: `edges.test.ts` (2). A run recorded on the phone and imported from the
  watch's GPX: Home "4 of 3, 30.3 km", the league tally 4 runs and 30.3 km.
  Challenge and community-goal distances would be doubled the same way (read
  only).
- Cause: an import checks only its own id (re-importing the same file is
  idempotent, `gpxImport.ts` `importId`). Nothing compares it with a run
  already saved over the same time (`gpxImport.ts:897`).
- Lock: none.

### C11 (C, reproduced; covered by a lock): a quality session with no session type is never credited

- Repro: `claims2.test.ts` (e). Every quality session the simulator filled
  (201 of 201 distinct tempo and interval days) stops filling it when the same
  run carries no session type, as a GPX import or a free run does. The bar is
  an average under 4:30 /km (`runClaims.ts:93-96`), which a warmed-up session
  rarely shows. The slot reads missed (C2's split), and a watch user's quality
  week is never ticked.
- Lock: PR-J-Q1 P3, STATUS 2026-10-08 ("The bar stays for a run with no
  session type, freeform or from Health"). This is the measured cost of that
  lock.

### C12 (C, read only): a session synced after the league settles never counts

- A Sunday run saved offline and synced after Monday 12:15 UTC: the group is
  settled and deleted (`leagues.js:211, 420-424`), so `refreshLeagueStanding`
  writes nothing. Home counts it, but the league result is already sent. The
  same holds for a run imported later.
- Lock: none. The turn is meant to run "after every timezone's Sunday has
  ended". It does not cover a late sync.

## Locked decisions worth reopening

- **PR-J-Q1 P29** (C1): written for an unconfigured slot, it now governs 84%
  of planned runs. A minutes floor would restore P2's intent.
- **PR-J-Q1 P1** (C2, C3): no day-early credit was meant against inference.
  The run carries the slot it was started from. A run on the day before
  could fill a slot that is otherwise missed, as the day-late one does.
- **PR-J-Q1 P4 / the non-mirror** (C4): one answer for race day.
- **App1 Q32 against TrainWk1 call 1** (C5): the streak should read the week
  the way the week reads itself.
- **The league's free-runner rule against Run9a** (C7).

## Swept clean

- No two planned runs share a date in 1,210 planned run days (`probe1`).
- The plan's lift count equals the schedule's lift days on all 3,997
  evenings (`league` (j)).
- The league's planned count equals Home's on the same day on 3,906 of 3,997
  evenings. Race week's rested lifts agree; the 91 that differ are C7. No race
  in the sweep was on a Monday, so the case of a race's rest days falling in
  the week before, with the league's stored figure taken before them, was not
  reached. Read only: it would count the rested lifts as planned.
- A run saved anyway fills no planned run and counts on neither Home nor the
  league (`claimableRuns`, `weekTally`), apart from C8.
- A treadmill run on race day fills no race day on either side, as designed.
- A correction changes a workout's sets and time only, never its date or
  identity (`workoutCorrection.ts:66`). A run's crop moves its distance, and
  the claim map's fingerprint includes distance.
- Retried finishes are idempotent: lift workout ids are deterministic, and
  so are GPX import ids.
- A circuit counts as a lift in every count, and in the first-week and
  launch rules once it reaches 7 minutes (client and server alike).
- Deleting a run moves its claim off the slot on the next read. Nothing about
  a claim is stored.
