# The training engine, audited again (30 November 2026)

The owner asked for every path a person can take through the running and
lifting engines to be tried, every decision held against the evidence, locked
ones included, and one list of what to change. Five passes ran in one
session against `origin/main` at 19e0a15: two path sweeps (running and
lifting), one over every change a person can make to a plan after setup, and
two checks against the published evidence (running and lifting).

**Nothing here is a lock.** Locks live in
`.claude/plans/programme-run-followups.md`. These files are measurements and
an evidence check; a change to a locked decision needs its own row.

About 190,000 plans were built and 8,000 seasons simulated. None threw, no
injury rule was broken, and the race plans broke none of the simulator's
structural rules.

## How far to trust each file

- **Path sweeps** (`running-paths.md`, `lifting-paths.md`, `plan-changes.md`):
  each finding is "reproduced" (a harness prints it) or "read only" (from the
  code). Line numbers are at 19e0a15 and drift; re-trace one before acting.
- **Evidence checks** (`running-evidence-check.md`,
  `lifting-evidence-check.md`): the engine was driven for the numbers. The
  papers were read as abstracts only, through Europe PMC; figures beyond the
  abstracts are as `docs/training-engine-2026-10/` records them. Every
  statement about another app is from memory. Their verdicts are SUPPORTED,
  DEFENSIBLE HEURISTIC, WEAK, CONTRADICTED or UNTESTABLE HERE.
- The simulator has a strength model and no muscle-size model, so a growth
  claim rests on the literature, not on a run. Whether real people add weight
  on their own, or stop at the row's number, is unknown; lifting items 18 and
  19 below turn on it.

| File                                                   | What it is                                                                                                                                                             |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [running-paths.md](running-paths.md)                   | 1,497 run seasons and 100 lifting-and-running seasons; what setup and the race planner say; one answer changed at a time                                               |
| [lifting-paths.md](lifting-paths.md)                   | 53,625 setups, 8,640 first weights, 62,650 hybrid weeks, 3,300 seasons on three lifter models, the finish rules walked set by set                                      |
| [plan-changes.md](plan-changes.md)                     | 3,162 lift-plan saves, 8,297 run-plan saves, sport changes, deletes, moved runs and clock gaps from mid-season states, through the real sanitisers and server handlers |
| [running-evidence-check.md](running-evidence-check.md) | 834 seasons measured number by number and held against the running evidence                                                                                            |
| [lifting-evidence-check.md](lifting-evidence-check.md) | 1,200 plans and about 1,350 seasons of 24 weeks held against the lifting evidence, with a verdict on every lock                                                        |
| [harnesses/](harnesses/)                               | Every harness, stored as `.ts.txt` so nothing runs them by accident                                                                                                    |

To run a harness again, copy it back under `src/__scratch__/<group>/` without
the `.txt` (a group's helpers, such as `lift/checks.ts` and `change/lib.ts`,
go with it), keep `src/__scratch__/` out of git (`.git/info/exclude`), and run
`npx vitest run src/__scratch__/<group>/<file> --reporter=verbose --silent=false`.

## Since this was written

- Items 3 and 4 (a lowered weight under the bar or at 0 kg): #3682.
- Item 1 (a change of lift days halving weights): #3681.
- Item 5 (a moved race date restarting the plan): #3680.
- Item 2: not a user path (above); nothing to change.

## The list, most serious first

✔ means the session's lead re-ran it and saw the same; the rest come from
one pass each, so reproduce before fixing.

### Errors: wrong numbers or lost progress

1. ✔ **Changing lift days in race week, or the week after, halves every
   working weight for good.** Squat 85 kg becomes 42.5 kg and is still 42.5
   four weeks later (`startingLoads.ts:457`, `carriedLoads.ts:44`).
   [plan-changes F3](plan-changes.md)
2. ~~**A typed weight is believed whatever it is.**~~ Not a user path.
   The engine follows any weight it is given (600 kg logged for 60 makes
   the next plan 602.5 kg), but every way into it checks the set first
   (`validateSet`, Lift16): over 500 kg is refused, and a weight more than
   twice the plan or 25% past the best asks before it counts, in a session,
   in an edited set and in Correct workout. The lifting sweep called the
   engine directly. [lifting-paths E2](lifting-paths.md)
3. ✔ **A loaded lift is lowered to 0 kg.** Two misses on a 1 kg kickback
   give "0 kg × 10–15", in about 21% of female beginners' home seasons
   (`countMiss`). [lifting-paths E1](lifting-paths.md)
4. ✔ **A barbell lift goes under the empty bar** after two misses, Ease back
   in, or race week's half weight: 17.5 kg, in 20% of full-gym seasons.
   Pgm8 L15 fixed only the plan as built. [lifting-paths E3](lifting-paths.md)
5. ✔ **Moving a race date by a week restarts the plan.** The long run goes
   from 28 km to 14 km with no faster sessions, and the toast says "Race plan
   saved" (`racePlanContinuation.ts:14`). [plan-changes F9](plan-changes.md)
6. ✔ **An ultra's back-to-back weekend breaks the plan's own rules.** The
   week rises 48 to 60% (the rule is 15%) and Saturday's run is 88% of
   Sunday's (the rule is 60%). Launch check 11 holds only for a runner with
   no starting point. [running-paths R-I](running-paths.md),
   [running-evidence 8](running-evidence-check.md)
7. **A marathon or ultra as the only effort in 90 days reads the runner 4 to
   7 VDOT slow**, and that unconfirmed figure judges most easy runs "too
   fast" (426 of 1,302 seasons). [running-paths R-E](running-paths.md)
8. **A new goal the day after a marathon ends its recovery:** a fartlek on
   day 3, 14 km on day 7. [plan-changes L1](plan-changes.md)
9. **Saving the lift plan in a race block** rebuilds a trail race's runs as a
   road week, and puts back the leg sets the race trimmed (40 to 44).
   [plan-changes F1, F2](plan-changes.md)
10. **With a starting point, the long run goes 24 to 28 km after a missed
    week** (26 without one): a rung is done by minutes or by distance.
    [running-paths R-G](running-paths.md)
11. **A typed race time has no lower bound:** a 5K in 3:00:00 is taken.
    [running-paths R-F](running-paths.md)
12. **A change of days mid-week drops the done marks** (Home says "3 of 3"
    with 2 to do), and a change while the last sets cannot be read drops
    weights (130 to 97.5 kg). [plan-changes F5, F3b](plan-changes.md)
13. **Two edges:** a no-date plan made at 23:00 on a Sunday counts that hour
    as week 1; cancelling a race in race week leaves the lifts in race week.
    [plan-changes F8, F7](plan-changes.md)

### Wrong or confusing plans

14. ✔ **An occasional runner on 5 to 7 days gets no faster running, no
    strides and no time trial all plan** (28 of 32 plans), so never gets
    paces; on 3 days the same runner has them from week 4.
    [running-paths R-H](running-paths.md), [running-evidence 1](running-evidence-check.md)
15. **A new runner is held to 3 runs a week for good** after asking for 4 to
    7, while setup says "5 runs a week"; on days next to each other they get
    one run a week, so the 9-week starter takes 18.
    [running-paths R-A, R-D](running-paths.md)
16. **"Good runway" for plans that cannot prepare the person:** a new
    runner's marathon peaking at 45 to 85 minutes, a 100K peaking at 60. A
    limit under 30 minutes is dropped with nothing said.
    [running-paths R-B](running-paths.md)
17. **The long run climbs in fixed 2 km steps,** so about a third of new and
    occasional runners' long runs rise over 10%, the spike the 2025 injury
    study (Frandsen) flags. [running-evidence 2](running-evidence-check.md)
18. **A beginner's bench and press miss or come down in 29 to 54% of
    sessions** when trained once a week: 2.5 kg is 7 to 10% of those lifts.
    [lifting-evidence 2](lifting-evidence-check.md)
19. **The plan cannot catch up with a light first weight.** A range lift
    adds one rep a session, so a once-a-week squat goes 90 to 97.5 kg in 24
    weeks, and someone who does what the row says stays 6 to 11 reps from
    failure. [lifting-evidence 1](lifting-evidence-check.md)
20. ✔ **Small muscles get no lift of their own on the commonest plans.**
    Three days at 60 minutes has no direct sets for side delts, biceps,
    triceps, calves or abs; on longer days calves and abs can keep two lifts
    while triceps get none. [lifting-paths E4](lifting-paths.md),
    [lifting-evidence 4](lifting-evidence-check.md)
21. ✔ **Home-gym beginners row three days a week** (736 plans, against the
    app's cap of two), and get nordic curls at 3 × 10–15, with a knee
    limitation too. [lifting-paths E5, E6](lifting-paths.md)
22. ✔ **Finishing rewards skipping.** Two of four sets made is a step; four
    tried with the last failed is a miss; every set at the limit holds the
    weight for good. [lifting-paths §3](lifting-paths.md)
23. ✔ **The default 3 lifts and 3 runs week** puts two runs and two
    full-body lifts back to back with a rest day free, and a beginner who
    picks Monday to Wednesday gets three full-body days in a row with no
    word. [running-paths](running-paths.md), [lifting-paths §3](lifting-paths.md)
24. **The marathon prediction and race-day splits are Riegel's:** a 22:00 5K
    gives 3:31:00, where the mileage model already in the code gives 3:42 to
    3:49. [running-evidence 5](running-evidence-check.md)
25. **After a race and its recovery the plan is empty,** and only Train's
    Run tab says so. [running-paths R-J](running-paths.md)
26. **Smaller:** an injury swap's note gives the substitute's reason; no
    equipment with a sore wrist gives 15-minute days of holds; race week has
    no faster running; interval lengths are not sized to slow runners.

### Decisions already called that the evidence does not back

27. **Get stronger is Build muscle with fives** (63 sets against 64): squat
    and bench lead once a week and nothing is under 5 reps. Strength follows
    how often and how heavy. Reopens Lift4 (4), Lift21 call 7.
    [lifting-evidence 3](lifting-evidence-check.md)
28. ✔ **Support my running is the strength plan** (identical in 240 of 240),
    at 13 to 20 leg sets a week against the evidence's 4 to 8.
    [lifting-evidence 7](lifting-evidence-check.md)
29. **A lighter week every fourth week** takes 41% of the sets in 6 of 24
    weeks; no trial shows it beating training on. Every sixth, or only when
    lifts come down. Reopens owner call (2).
    [lifting-evidence 6](lifting-evidence-check.md)
30. **Counting an indirect set as a whole set** is contradicted by the
    largest analysis (Pelland: half fits best), and the Weekly volume card now
    widens to the plan's own numbers, so it never reads low or high. Reopens
    ADR-0010. [lifting-evidence 8](lifting-evidence-check.md)
31. **Volume follows the clock at both ends:** 14 sets a week to 126, and a
    beginner gets an intermediate's week (102 against 99). Reopens Lift4 (5).
    [lifting-evidence 5](lifting-evidence-check.md)
32. **The 15% weekly cap** has no evidence behind it and is not held for
    runners building from little. [running-evidence 13](running-evidence-check.md)
33. **Changing a plan says too little:** the Run plan editor has no
    confirmation, and the lift days dialog does not say what is lost.
    [plan-changes](plan-changes.md)

### Setup answers that change nothing

- Build muscle and Lose fat give the same plan (the evidence supports it, but
  the question then has four answers for five options).
- Home gym and Minimal give the same plan; the pull-up bar answer changes
  nothing on a home gym.
- Raising your level in Settings keeps a beginner's lifts.
- Age, height and the nutrition phase are not training inputs.

## What holds up

- Pace tables match Daniels's, with no reversal.
- Tapers for 10K and up sit in the evidence's band; missed weeks and long
  breaks are handled sensibly; race week rests the lifts.
- Rep ranges by role, rest times, effort cues and the main lift first.
- Plans of 3 to 5 days at 45 to 60 minutes land on the evidence's volume
  band for chest, back and legs.
- Every setup kept to the injury table.
