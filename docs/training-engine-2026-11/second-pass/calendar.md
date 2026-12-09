# The calendar and the week rollover under irregular use (30 November 2026)

Second-pass audit of the training engines' calendar: when the app is opened,
on which weekday and hour a plan is made, clock changes, the year end,
29 February, a phone that changes time zone, and saves made before the week
has rolled. Research only: no tracked file was edited, nothing committed.
Working tree at the session's HEAD (the three open fixes, #3680 to #3682,
are not in it and are treated as known).

Severity: **A** wrong data or could hurt; **B** wrong or confusing plan;
**C** improvement. "Reproduced" = a harness prints it; "read only" = from
the code.

Harnesses: `harnesses/calendar/` beside this file (`.txt` suffix). To run
one, copy the folder to `src/__scratch__/calendar/` without the suffixes and
run `npx vitest run src/__scratch__/calendar/<file> --reporter=verbose
--silent=false` (prefix `TZ=…`). `season.ts` is a copy of
`src/test/sim/liftSeason.ts` with three hooks added (`opens`, which days the
app is opened; `beforeRollover`; `twiceADay`, unused); `inv.ts` holds the
checks each opened morning is held to; `lib.ts`, `snapshots.ts` and
`runSave.ts` are the first audit's, unchanged.

The checks on every opened morning (`inv.ts`): the lift week is today's; a
race, starter or rolling plan's run week is today's; a race plan's
`runPlan.currentWeek` equals the week the race date gives for its run week
(`totalWeeks − 1 − weeks to race week`, 0 in a lead-in); the lifts are in
race week (`raceWeek: "race"`) exactly in the race's calendar week and in
taper exactly one and two weeks before; race week holds the race run on the
race date; a week the rollover just reached plans no run before today; no
run before setup; every run's `weekKey` matches its date; the lift week
number never goes back and moves at most one per calendar week (the race's
"after" week aside); a race plan's calendar lighter week falls on the run
plan's step-back week. The simulator's own rules ran as well.

## Findings, most serious first

Ordered by harm times reach: K2 stores wrong data (A) but needs a save in a
narrow window; K1 is a B that every hybrid on the commonest layouts meets
the first time they come back on a Sunday.

### K1 (B, borders on A; reproduced): a race plan caught up on a day after its week's last run day loses a week of its count for good, and its lifts sit a week behind

**Repro** (`sundayOpen.test.ts`, `OPENMODE=once`): setup Monday 9 March
2026, 3 lifts + 3 runs (the default layout: runs Tue, Wed, Sat; no Sunday
run), half marathon Sunday 5 July. Opened every day, except away Monday 6 to
Saturday 11 April; opened again Sunday 12 April.

```
2026-04-05  lw=2026-03-30 rw=2026-03-30 | cw=3/17 honest=3
2026-04-12  lw=2026-04-06 rw=2026-04-13 | cw=4/17 honest=5   <<< counter
2026-04-13  lw=2026-04-06 rw=2026-04-13 | cw=4/17 honest=5   <<< lift week stale (all week)
2026-04-20  lw=2026-04-20 rw=2026-04-20 | cw=5/17 honest=6   <<< counter, for good
```

Through the season simulator (`patterns.test.ts`, persona `hybrid-3-3`,
pattern `awayMonSat-back-Sun@wk6`, real training and runs): away 20 to 25
April, back Sunday 26 April; from then on the plan says one week less; in
race week (22 June, race Sunday 28 June) the lifts are `taper` (two sessions
done at taper sets) instead of race week's one short session, and the week
after the race is a full `progression` week instead of the lighter "after"
week; the calendar lighter week lands on block week 8 instead of the
step-back week 7; Train's strip reads "Week 15 of 16" in race week.

**What the person sees**: the run sessions are right (the generator places
them from the race date), but the week count is one low, every lifting
week tied to the race block is a week late (lighter weeks, the leg trim's
build weeks, taper, race week, the week after), and on the Monday after the
return the lifts are still last week's (`liftWeekKey` a week old all week:
a session done on the Sunday of the return counts toward the new week, and
the week number does not move until the Monday after).

**How often**: every time a race plan is first opened in a week on a day
after that week's last run day: back from a holiday, illness or a busy week
on a Sunday, or someone who opens the app at weekends. Default layouts with
no Sunday run: 2 lifts + 4 runs, 3 + 3, 4 + 3 (`sundayOpen` found exactly
these three). Each such open adds another week of lag. Measured:

- `sundayOpen` (opened only on the day after the week's last run day): 24 of
  24 race plans on those layouts (5K to marathon, 10 and 16 weeks) drift,
  the 16-week 5K to `cw=8/17` in race week, lifts never in race week. With
  one week away (`OPENMODE=once`): 24 of 24 lag by exactly one for good.
- Season simulator, `hybrid-3-3`, 34 open patterns × 7 start weekdays:
  59 of 238 seasons (every pattern with a Sunday first-open: Sundays only,
  weekends, every 3rd or 10th day, alternate weeks, and gaps of 1 to 8 weeks
  or 8 days that end on a Sunday). 1,517 mornings with the count wrong,
  141 race-week mornings without race-week lifting, 303 mornings with a
  lighter week off the step-back week, 266 mornings with the lift week a
  week old.
- Plans made on every weekday and hour (below), opened only on Sundays
  (London): 416 of the 812 10K plans on 3 runs a week drift (3,128 mornings
  with the count wrong, 248 race-week mornings without race-week lifting);
  none of the 3 + 4 plans.
- The same simulator sweep from autumn and year-end starts (28 September,
  19 October and 21 December 2026, 15 February 2027; London and New York,
  2,652 seasons each, identical results): 38 of 204 seasons for 3 + 3,
  30 of 204 for 2 + 4, 38 of 204 for 4 + 3; none for 3 + 4 or 2 + 3.
- The simulator's own race-weeks rule (`raceWeekFailures`, which reads the
  race's weeks off the calendar) agrees: 73 weeks flagged each for 3 + 3
  and 4 + 3, 96 for 2 + 4 (over 68 seasons each, starts Monday and Sunday).
  Its 18 and 62 flags for the 3 + 4 and 2 + 3 hybrids are all weeks in which
  the app was never opened, which that rule reads as unrolled; the checks
  on opened mornings found nothing there.
- A race on a Monday with the app opened the Sunday before (couch-to-5k,
  `sundays` pattern): race week counted as the week before it (7 seasons).
- Layouts with a Sunday run (3 + 4, 2 + 3, the marathon and ultra personas):
  0 of 1,960 seasons in UTC and Auckland, because a Sunday open still has
  Sunday's run left.
- A plan with no race date: its count is right (`rollingWeek.ts` adds the
  week, `planWeekOf(weekStart)`), but the lift week is a week old all week
  (6 of 6). A starter plan: the same lift-week lag (12 of 12).

**Expected**: the count of a plan whose runs start on next week's is next
week's, as a plan with no race date already does ("one week on in a plan
already running", `rollingWeek.ts:134-140`); the lifts move into the week
the runs are in, or the next rollover moves them on Monday.

**Cause**: the rollover's last week is planned from today (`plannedFrom`,
`weekRollover.ts:729`); with no run day left, `raceWeekFromToday`
(`racePlanContinuation.ts:113-136`) builds NEXT week's runs and returns that
week's `weekStart`, which `regenerateRacePlan` drops
(`weekRollover.ts:282-293`); the record keeps the carried count
(`weekRollover.ts:309`, `112`), which `nextRunWeek` set for THIS week
(`weekRollover.ts:526-531`). The lift side was moved only to this week
(`advanceLiftWeek` to `next.weekStart`, `weekRollover.ts:635-637`). On the
Monday after, the run week equals today's, so the run rollover stops
(`weekRollover.ts:708`) and the lift rollover never runs for a race plan
(`weekRolloverAnchor` is the run side, `weekRollover.ts:757`,
`programMaintenance.ts:135-160`). Everything the lifts take from the race
block reads that count (`raceBlockWeek`, `weekPrescription.ts:114-145`;
`raceLiftWeek`, 159-168; `calendarLighterWeek`, 199-206). A plan save
re-derives the count from the race date (`planBuilder.ts:1151`), so a save
repairs it until the next such open.

**Lock**: Run19's STATUS 2026-10-11 decided that a plan _saved_ after its
week's last run day starts on next week's runs, with the lifts on a long
first week "moved with the runs from the Monday after"; the rollover's
catch-up and the race count are not addressed, and the lifts are not moved
that Monday. Run24 (3)'s rolling row (plan file line 613) says such a week
is "one week on in a plan already running", which the race path does not
do. Not a decision: a defect inside the locked behaviour.

### K2 (A, narrow reach; reproduced): a plan save before the week has rolled keeps last week's done lifts as this week's, and for a race plan moves the race count on for good

The coordinator's lead, confirmed and widened. `staleSave.test.ts`,
`staleSaveLifter.test.ts`.

**Repro, any lifter**: an intermediate lifter's plan as it stood on Sunday
15 March (3 of 4 lifts done). On Monday 16 March at 01:00, before the
rollover, Lift plan › Save with nothing changed; then the rollover runs.
Control (no save): week 2, 0 of 4 done. After the save: week 1, **3 of 4
done** on Monday morning and the week number held. From the plan of Sunday
29 March the lighter week moves from 30 March to 6 April. 28 of 28 Sundays
across two lifter personas (`intermediate-man`, `novice-man`) carry last
week's done lifts into the new week.

**Repro, race plan**: `hybrid-3-4-trim`, plan as of Sunday 12 April, Run plan
› Save (or Lift plan › Save) with nothing changed on Monday 13 April 01:00:

```
after save  lw=2026-04-13 rw=2026-04-06 wkNo=5 done=3/3 | cw=5/16 honest=4 | runs 04-07 … 04-12 and 04-14 … 04-19
rollover    lw=2026-04-13 rw=2026-04-13 wkNo=5 done=3/3 | cw=6/16 honest=5   <<< counter
2026-06-15  lifts in race week, one week before the race (race 28 June)
```

A save on Monday 1 June (race Sunday 28 June) one week stale puts the
lifts into taper at once, three weeks before race week; three weeks stale,
into race week's one short session at once, three weeks before race week
(the coordinator's "race months early" is the same at a longer gap). Over
four race personas (`hybrid-3-4-trim`, `hybrid-2-3-trim`, `sub-3-30`,
`half-3-days`), every Sunday of the block, 1 and 3 weeks stale: 96 of 100
Run plan saves and 96 of 100 Lift plan saves left the count ahead for the
rest of the plan, by the weeks it was stale (the 4 clean ones were saves in
race week itself); 48 of the 200 put the lifts into taper or race week on
the spot, in the wrong week.

**Reachability**: the rollover waits while a session is still on the phone
(`finishOutstanding`, `useProgram.ts:304-316`, checked at 1230 and 1373): an
open lift session, a lift draft from the plan's week with a working set
done or a run begun in an earlier week, each for up to six hours from its
last write (`sessionsOnPhone.ts`, `HOLD_MS`), or a completion still queued.
So: a Sunday-evening lift left open with a set logged, then Settings › Run
plan or Lift plan › Save (or Train's Rebuild for N min) after midnight and
before the hold lapses. A save that lands after the rollover's write is
refused by the server's merge (`functions/lib/stateTransition.js:36-40`),
so only a save that lands first does this. A save several weeks stale needs
the seconds before the first rollover after a long absence (the rollover
also waits for the layoff read). No other path to a stale plan was found:
a successful rollover replaces the run days wholesale, and the load-time
rebuild keeps only this week's (`weekRollover.ts:288-290`).

**Cause**: (a) a save keeps a lift anchor only when it is ahead, else stamps
this week (`firstLiftWeekKey`, `planBuilder.ts:1447-1456`, written at 1405) without `advanceWeek`, and a save that keeps the day count keeps the
days with their done marks (Pgm5), so last week's state becomes this
week's; (b) the race build passes ALL stored run days as kept
(`planBuilder.ts:1128`; also 1055, 1093, and `raceGoalPlanner.ts:501`), and
`preserveEditedRunDays` keeps every day dated before today
(`racePlanContinuation.ts:43-51`), so last week's runs are saved beside
this week's. `raceFinalWeekNow` takes the first run day's week as the run
plan's (`planBuilder.ts:970-975`), so the lift week counts as weeks later
than it is, and the next rollover moves on from the oldest run day's week
(`runWeekKeyOf`, `programMaintenance.ts:114-122`), adding those weeks to a
count the save had just set right. The rollover's own rebuilds filter to
this week (`weekRollover.ts:288-290`, `rollingWeek.ts:215-218`); the save
does not.

**Lock**: none. Lift21/Pgm5 say a save keeps the week; neither covers a
week the calendar has left.

### K3 (C; reproduced): a recovery week reached partway through plans runs on days already gone

**Repro**: `hybrid-3-4-trim`, `sundays` pattern: race Sunday 28 June
logged; next opened Sunday 5 July: the recovery week holds Saturday 4 July
`easy_20` as planned (it reads as missed); opened Sunday 12 July: Tue 7,
Sat 11 planned behind today.

**How often**: 52 mornings in 36 of 1,960 seasons (UTC; Auckland the
same), all in recovery after a logged race, on patterns that skip days.
(The other 122 mornings of runs dated before today were race weeks first
opened after race day, which keep their week for the race's own ending by
design, R3.)

**Expected**: the week reached plans no run before today, as the rollover's
own comment says (`weekRollover.ts:686-689`) and the race and rolling
branches do.

**Cause**: the recovery branch of `nextRunWeek`
(`weekRollover.ts:478-496`) builds the whole week
(`scheduleRecoveryWeekV2`) and ignores `next.plannedFrom`.

**Lock**: RUN-H1 keeps recovery across a rollover; Run19 says no run before
today. Not decided either way for recovery.

### K4 (C; read only): the weekly fell-behind check grades the week before it ends west of UTC−5

`weeklyFellBehindCheck` runs Monday 05:00 UTC (`functions/index.js`,
`schedule("0 5 * * 1")`) and grades the UTC prior Monday to Sunday
(`functions/lib/fellBehindWeek.js:30-51`). That is Sunday 21:00 or 22:00 in
Los Angeles, 19:00 in Honolulu: a run later that Sunday never counts, and
the week can be flagged as fallen behind before it is over. East of UTC the
week is over. The recap push already goes by local time
(`maybeSendWeeklyRecap`). No lock found.

### K5 (C; reproduced): flying west across the week boundary drops the old week's Sunday

`travel.test.ts`: a 3 + 4 hybrid opens the app Monday 20 April 09:00 in
Auckland (the week rolls); two hours later in Los Angeles it is Sunday
19 April. The plan holds only the new week: Sunday's `long_14k` of the old
week is gone, the lifts are already reset, and Home's week for 13 to
19 April shows no runs. Nothing breaks after: Monday rolls nothing and the
plan carries on. Flying east (Los Angeles Monday to Auckland Tuesday) is
clean. The engine reads only local dates, so nothing else moves with the
zone.

### K6 (C; reproduced; locked, mentioned for completeness): a plan made at 23:59 plans a run that day

791 of 6,132 plans in each time zone (every plan made at 23:59 on a day with
a run slot): a run dated today, at one minute to midnight. Run19 decided a
plan starts the day it is made; the first audit's F8 is the Sunday-night
form of the same rule.

## Swept clean

- **Plans made on every weekday at 00:01, 06:00, 12:00 and 23:59**, in ten
  weeks (an ordinary March week; the weeks of each clock change in 2026 for
  New York, London and Auckland; 21 and 28 December 2026, the second of
  them ISO week 53; the week before 29 February 2028), for a lifter, a
  starter, a plan with no race date, 5K and half plans 6 to 111 days out
  (a race on every weekday), and 10K plans whose race is on a clock-change
  Sunday, 31 December 2026, 1 or 3 January 2027, 29 February or 5 March
  2028: 6,132 plans per time zone, opened every day through the race and
  the week after (each day twice, the second open changing nothing). UTC,
  Europe/London, America/New_York, Pacific/Auckland and America/Santiago
  (whose clock change skips midnight): no wrong count, no run before setup
  or before today, every race run on its date, lifting in race week exactly
  in the race's week, taper the two weeks before, the lift week number
  never skipping or doubling. Opened Mondays only (London, Auckland):
  clean. Opened Sundays only: clean for the 3 + 4 layout, K1 for the
  3-run 10K plans (above), and race weeks first opened after race day
  keep their week for the race's ending (R3, by design).
- **The season simulator under 28 open patterns** (daily; Mondays only;
  Sundays only; weekends; every 3rd and 10th day; alternate weeks; away 1,
  2, 3, 4, 5, 6 and 8 weeks from three points; 34 with away Monday to
  Saturday or 8 days and back on a Sunday) × 7 start weekdays × 10 personas (3 + 4 and
  2 + 3 hybrids with races, sub-3:30 marathon, half on 3 days, couch to 5K,
  starter, 10K with no date, trail 50K, intermediate and novice lifters):
  1,960 seasons in UTC and in Auckland (a 26-week season crossing both of
  its clock changes), identical results; everything flagged is K1 (the
  Monday-race case) or K3. With 13 personas (the 2 + 4, 3 + 3 and 4 + 3
  hybrids added) from autumn and year-end starts in London and New York,
  2,652 seasons each: identical results, everything flagged K1 or K3. The
  simulator's own rules (Home's card against Train's next lift, a run day
  with no card, race day's card, week numbers, runs before the plan) raised
  nothing calendar-related beyond K1.
- Pure lifters under every pattern: week number held over untrained weeks,
  lighter week every 4th trained week, no skipped or double-counted week.
- Gaps up to 8 weeks and the 12-week cap per pass: caught up in one or two
  passes, re-entry weeks for runs, the next day's open moving nothing.
- Lead-in plans (made Thursday to Sunday) under irregular opens: week 1 is
  the Monday after, for runs and lifts alike, unless K1 strikes on its
  first Sunday.
- No ISO week numbers are used anywhere (`getISOWeek` and the like): the
  engine counts weeks by Monday date keys, and every day count goes through
  calendar days or rounds the hour away (`calendarDaysBetween`,
  `wholeWeeksBetween`, `raceCalendarWeeks`); the ms-based sites found
  (`represcribe.ts:342`, `runScheduler.ts:1530`, `sessionCompletion.ts:178`,
  `layoffDetection.ts:296`, `hybridTrainingLoad.ts:180`) all round.
- The phone opened at 23:59 and again at 00:01 is two dates and rolls on the
  second exactly once (`useLocalDateKey` re-reads on focus, visibility and
  every 30 s); `useProgram`'s fresh `localWeekKey()` against a stale `today`
  can only hold the rollover back until `today` catches up, never move it
  twice.

## Harnesses and outputs

| Harness (`harnesses/calendar/`)                    | What it does                                                                                                                                                                              | Findings                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `sundayOpen.test.ts.txt`                           | Setups on every lift/run day count with no Sunday run; `OPENMODE=weekly` opens only on the day after the week's last run day, `OPENMODE=once` daily with one week away ending on that day | K1 (`sundayOpen-weekly.out`, `sundayOpen-once.out`) |
| `patterns.test.ts.txt` + `season.ts.txt`           | The season simulator with 28 to 34 open patterns × start weekdays × personas; env `ONLY`, `PAT`, `SHIFTS`, `STARTS`, `TAG`, `DUMP`, `SIMFAIL`                                             | K1, K3 (`patterns-*.out`)                           |
| `staleSave.test.ts.txt`                            | Race plans saved (Run plan, Lift plan) on a Monday before the rollover, 1 and 3 weeks stale, followed to the race; a control with no save                                                 | K2 (`staleSave.out`)                                |
| `staleSaveLifter.test.ts.txt`                      | The same for pure lifters                                                                                                                                                                 | K2 (`staleSaveLifter.out`)                          |
| `setupSweep.test.ts.txt`                           | 6,132 plans per time zone made on every weekday at 4 hours around clock changes, the year end and 29 February; `OPEN=daily`, `weekly` or `sundays`; `WEEKS` narrows                       | K6, clean list, K1 with `sundays` (`setup-*.out`)   |
| `travel.test.ts.txt`                               | The phone's zone changed mid-plan, west and east across the week boundary                                                                                                                 | K5 (`travel.out`)                                   |
| `inv.ts.txt`                                       | The checks on each opened morning                                                                                                                                                         | —                                                   |
| `lib.ts.txt`, `snapshots.ts.txt`, `runSave.ts.txt` | The first audit's helpers, unchanged                                                                                                                                                      | —                                                   |

Not driven: the server's sweeps other than the simulator's own
(`serverMorning`: the race reconciliation and the fell-behind flag), the
leagues and the weekly review; saved-run claims across a week boundary;
the iOS app's resume path beyond `useLocalDateKey`.
