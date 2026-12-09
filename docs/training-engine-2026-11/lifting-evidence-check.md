# Lifting engine against the evidence (30 November 2026)

Research only. Nothing tracked was edited. The engine was driven, not read:
`buildOnboardingPlan` over 1,200 setups (5 goals x 2-6 days x 3 levels x
30/45/60/75 minutes x 4 kits; 0 threw), and the app's season simulator
(`src/test/sim`) over 1,152 seasons of 24 weeks plus 200 targeted ones.

Raw numbers (`liftev-measure.json`, `liftev-progress.json`,
`liftev-detail.json`) were not kept; the harnesses write them again. Harnesses: [`harnesses/liftev/`](harnesses/liftev/)
(`measure.test.ts`, `progress.test.ts`, `detail.test.ts`, stored as `.ts.txt`).

Verdicts: SUPPORTED / DEFENSIBLE HEURISTIC / WEAK / CONTRADICTED / UNTESTABLE HERE.

How to read the simulator numbers. Its lifter does exactly what the row says
and stops at the target ("literal follower"), unless marked "loads their own"
(`calibrates` + `picksUpHeavier`). It has a strength model and no muscle-size
model, so it can show how far from failure a plan keeps someone, and cannot
show what that costs in growth. Gains by level (novice 22-37% in 24 weeks,
intermediate 6-9%, advanced 2-4%) are the model's inputs, not findings.

Sources checked on the network today (Europe PMC reachable; abstracts only):
Pelland et al., Sports Med 2026 (PMID 41343037: fractional counting fits best;
volume helps growth and strength with diminishing returns, sharper for
strength; frequency matters for strength, compatible with nothing for growth);
Robinson 2024 (PMID 38970765: growth rises as sets end nearer failure,
strength does not); Coleman 2024 (PMID 38274324: a week off mid-block, no
growth benefit, less strength); a new deload RCT, Sci Rep 2026 (PMID 41730991:
untrained men, deloads neither hurt nor helped); Singer 2024 (PMID 39205815:
small growth benefit of resting over 60 s, none detected past 90 s);
Huiberts 2024 (PMID 37847373: small lower-body strength interference in men,
none in women); Nuzzo 2023 (PMID 36696264: sex gap larger in the upper body);
autoregulation, J Exerc Sci Fit 2025 network meta-analysis (PMID 40791980:
APRE, velocity and RPE loading beat fixed percentages for 1RM) against
Hickmott 2022 (PMID 35038063: similar); supersets, Sports Med 2025
(PMID 39903375); Androulakis-Korakakis 2021 (PMID 34527944). Everything else is
as `docs/training-engine-2026-10/lifting-evidence.md` grades it.

---

## Ranked findings

### 1. The plan cannot catch up with a light first weight on its own

- **Decision:** Lift4 (1) "a coach that follows you", (3) silent first guess,
  (6) one rep a session then a step; owner call (5) no "reps left" tap;
  decisions.md L14 Kept, F9/L11 Kept. **Reopens all four.**
- **Measured:** on a range lift the target climbs one rep per session
  (`programEngine.ts`: next target = reps done + 1) and steps at the top. A
  6-10 main lift trained once a week, with a lighter week every fourth, takes
  one 2.5 kg step per 6.7 weeks: squat 90 -> 97.5 kg in 24 weeks (+8%), which
  is about an intermediate's own rate of gain (+9%). So a gap never closes.
  Intermediate, Build muscle, 3 days, literal follower, last-set reps in
  reserve at weeks 2/8/16/23:
  - first weight 3 reps short of failure by Epley's formula, the app's own
    estimate (the simulator's rep model, Nuzzo 2024, makes that about 6 on a
    squat): squat 6/8/7/6, deadlift 6/5/6/7, never under 4 in 24 weeks;
  - 5 reps short: squat 9/10/9/8, deadlift 8/8/8/9, bench reaches 3 in
    reserve in week 16;
  - 7 reps short: squat 11/11/11/10, bench 9/9/8/6.
    Beginners: 67-93% of supporting sets in weeks 17-24 on Build muscle (51-88%
    on Get stronger) end more than 4 reps from failure (their strength grows faster than a rep a session).
    The same people loading their own weights: 0-3 in reserve from week 1 on
    every lift, 0-3% of supporting sets past 4 in reserve.
    Get stronger's fixed 5s step every session and do catch up: weeks 6-15.
- **Evidence:** growth rises as sets end closer to failure (Robinson 2024,
  verified; moderate, exploratory). Strength is not sensitive to it, but wants
  80% of 1RM or more (ACSM 2026), which a light start misses for weeks.
  Loading from performance or effort beats fixed prescriptions for 1RM in the
  2025 network meta-analysis (small to moderate; Hickmott 2022 found no
  difference). The first weight is a bodyweight multiple with no check
  against anyone's real lifts.
- **Verdict:** WEAK for anyone who does what the row says; DEFENSIBLE for
  people who pick their own weights. How many follow literally cannot be told
  here.
- **Who:** every new account; worst for Build muscle and General fitness
  intermediates on once-a-week lifts, and beginners' supporting lifts.
- **Change:** make the first two sessions of each lift a finding session:
  last set "as many as you can with 2 left", and set the weight from that set
  (reps done at the weight give an estimate; jump straight to it within the
  15% rule per session). After that, when every set reaches the top with the
  last set logged well above target, take two steps. Prefill a range lift's
  rows with the top of the range, not last time plus one. Expected: literal
  followers reach 2-3 in reserve in 2-3 sessions instead of 4-6 months.
- **Product:** Fitbod, Alpha Progression, RP Hypertrophy and JuggernautAI all
  set loads from logged performance or an effort answer (memory only). Hevy
  and Strong prescribe nothing (memory only).
- **Confidence:** high on the mechanics; medium on the growth cost.

### 2. A beginner's bench and press miss or come down in a third to a half of sessions

- **Decision:** Lift4 (6) fixed targets for every beginner's main lifts, a
  step each time every set lands; owner call (1) two misses, 10% lighter;
  decisions.md L4 / F4 Kept. **Reopens Lift4 (6) for beginners.**
- **Measured (24 weeks, 4 seeds a cell, full attendance):** beginner bench
  missed or lowered in 19-46% of sessions on Build muscle (3 x 8) and 17-42%
  on Get stronger (3 x 5); overhead press 19-54% and 13-38%. The low ends are
  the plans that train the lift twice a week; once a week it is 29-54%. Median last-set
  reserve on the Build muscle bench is 0 in every third of the season. Squat
  and deadlift: 4-29%. An intermediate on a range misses 0-13%.
  The cause is arithmetic: 2.5 kg on a 35 kg bench is 7%, on a 25 kg press
  10%, per session, against a novice gain near 1% a week (measured 22-27% in
  24 weeks; the evidence expects 20-30% in 16).
- **Evidence:** day-to-day 1RM noise is 3-5.5% (Grgic 2020), so a single
  session at the limit says little; the 10% drop is convention. The L4
  measurement tried a weekly step, a 5% drop and an e1RM trend, not a range
  for beginners' presses or a half step by default.
- **Verdict:** WEAK, by the engine's own measurement.
- **Who:** every beginner; women and lighter people most (smaller lifts,
  same 2.5 kg).
- **Change:** beginners' upper-body main lifts take a range (3 x 6-10, or
  3 x 4-6 on Get stronger), the rule intermediates already have; or any lift
  under about 50 kg steps half a step (small plates on by default where the
  kit has them, otherwise two good sessions before a step). Keep the fixed
  step for squat and deadlift. Expected: press misses from about 40% to under
  15%, the same end weight.
- **Confidence:** high.

### 3. Get stronger is Build muscle with fives

- **Decision:** Lift4 (4) four goals as dials on one engine; Lift21 calls 3
  and 7 (one heavy main a day; no heavier and lighter days); decisions.md L2
  Kept, L3, L19 unbuilt. **Reopens Lift4 (4)/(5), L2, Lift21 call 7.**
- **Measured:** at 4 days x 60 minutes Get stronger has 63 sets a week and
  Build muscle 64, the same lifts in the same order. Main lifts are 4 x 5
  only (first weights 60/92.5/107.5 kg bench/squat/deadlift for an 80 kg
  intermediate man; 80-88% of true max late in the season). Nothing is ever
  prescribed under 5 reps. Main-lift exposures a week, intermediate, 60
  minutes: 4 days squat 1 (4 sets), bench 1 (4), deadlift 1 (3), press 2 (7);
  5 days squat 1, bench 2; 6 days bench 1; deadlift always 1 x 3 sets. Every
  built day is "moderate": no undulation at all.
- **Evidence:** strength responds to how often the lift is practised (once a
  week gave 0.73 of twice, three times 1.14: Pelland, verified) and barely to
  weekly sets past 4-5 direct sets; heavy loads at 80%+ and specificity
  (ACSM 2026; Currier 2023); undulating beats flat for strength (Williams
  2017; Moesgaard 2022, moderate). L2's simulation could not test frequency,
  as it says itself (the model counts the hack squat as squat practice).
- **Verdict:** WEAK past the novice stage; DEFENSIBLE for novices.
- **Who:** intermediate and advanced lifters who pick Get stronger, on 4-6 days.
- **Change:** on Get stronger, squat and bench lead two days each (the second
  a lighter or shorter exposure, 3 x 3-5), deadlift once, and the time comes
  from supporting sets; one heavier top set (2-4 reps) on a lift's first day
  for intermediates. Expected by Pelland's curve: up to about a third more
  strength gain on those two lifts if today's second day counted for nothing;
  less in practice, since the hack squat and dumbbell bench carry over.
- **Product:** JuggernautAI and the coaching templates train squat and bench
  2-3 times a week with top sets (memory only).
- **Confidence:** medium-high on the direction, low on the size.

### 4. On the commonest plans the small muscles get no lift of their own

- **Decision:** Lift21 / ADR-0013 (time sets the number of lifts, each keeps
  3-4 sets), Lift22 call 1 (pairs only at 30 and 45 minutes), Eng1 call 5
  (direct work at least once, "time still wins"). **Reopens Lift21 calls 1-2,
  Lift22 call 1.**
- **Measured (Build muscle, intermediate, full gym, direct sets a week at
  30/45/60/75 minutes):**
  - 2 days: side delts 0/0/0/0, biceps 0/0/0/4, triceps 0/0/0/0, calves
    0/0/0/6, abs 0/0/0/3;
  - 3 days: side delts 0/0/0/3, biceps 0/0/0/3, triceps 0/0/0/0, calves
    0/0/0/6, abs 0/0/0/6;
  - 4 days: side delts 0/0/3/3, triceps 0/0/0/3, rear delts 0 at every length.
    Counted Pelland's way (direct + half of indirect) a 3-day hour gives biceps
    5, triceps 5.5, side delts 0, calves 1.5, abs 0. Across all 60 Build muscle
    full-gym plans, of 420 muscle readings 20% are under 4 fractional sets (the
    smallest dose Pelland could detect), 48% are 4-10, 30% are 10-20, 2% over 20.
- **Evidence:** dose-response with the steepest part at the bottom (4 sets
  2.2%, 10 sets 4.2% growth over control); side delts get little from presses.
  Agonist-antagonist supersets keep volume in less time (2025 meta-analysis,
  verified in abstract); resting past 90 s adds no detectable growth
  (Singer 2024), and the 6-10 main lift rests 180 s because its bottom is 6.
- **Verdict:** WEAK against the goal's own name for 2-3 day lifters, the
  group Lift4 (4) says the defaults are centred on. Eng1 call 5 is not met at
  3 days or under, or at 45 minutes or under.
- **Change:** in order of cost: (a) Build muscle and General fitness main
  lifts on a range rest 150 s, not 180 s (about 2 minutes back a day);
  (b) Lift22's pairs at every length for the last two lifts of a day (a curl
  with a pushdown, a lateral raise with a calf raise), which the 60-minute
  day does not have today; (c) on 2-3 day plans the main lift takes 3 sets
  and the minutes go to one more isolation. Expected: 3 direct sets each for
  two or three small muscles on a 3-day hour.
- **Product:** RP Hypertrophy and Alpha Progression let the person choose
  muscle emphasis; Fitbod rotates small muscles in by recovery (memory only).
- **Confidence:** high on the measurement; medium on which fix is best.

### 5. Volume follows the clock at both ends, and a beginner gets an intermediate's week

- **Decision:** Lift4 (5) "time decides the volume and the table is only a
  ceiling", beginner tier at two thirds; Lift21 call 2. **Reopens Lift4 (5).**
- **Measured:** weekly sets, Build muscle, at 30/45/60/75 minutes:
  2 days 14/19/26/38; 3 days 21/32/41/57; 4 days 32/50/64/83; 5 days
  42/63/81/104; 6 days 50/76/99/126. Beginners get the same or more
  (4 days 33/45/63/75; 6 days x 60: 102 against 99): their supporting lifts
  take 2 sets, so more lifts fit the time. A beginner's Build muscle plan reads over its
  own two-thirds ceiling on some muscle in 13 of 20 full-gym setups.
  6 days x 75 minutes: 21 sets in a day (the app's ceiling at that length),
  biceps and triceps 36 each counted one for one, 24 fractional, of which 12
  direct. 2 days x 30: chest 3 fractional sets, biceps 1.5.
  In the middle (3-5 days, 45-60 minutes) the big muscles get 9-17 fractional
  sets, which is the evidence's intermediate band.
- **Evidence:** novices grow on 6-12 fractional sets; returns diminish and
  nothing is detectable past about 31 (Pelland); nothing supports six
  75-minute days for a beginner, and nothing shows it harms either
  (recovery is individual, untestable here).
- **Verdict:** SUPPORTED in the middle; WEAK at both ends.
- **Who:** beginners on 5-6 days or 75 minutes; anyone on 2 x 30.
- **Change:** a beginner's day stops at its lifts' 3/2/2/2 sets and about 12
  fractional sets a muscle a week, and ends early where the minutes outrun
  that, saying so once. At 2 x 30, pairs as in item 4 so chest, back and
  quads reach 4-6. Leave the middle alone.
- **Confidence:** medium-high.

### 6. A lighter week every fourth week is more often than the evidence can defend

- **Decision:** Lift4 (9), owner call (2); decisions.md L1 Kept. **Reopens
  owner call (2).**
- **Measured:** intermediates and up on 3+ days: weeks 4, 8, 12... are
  lighter, 6 of 24. Sets fall 41% (41 -> 24, 64 -> 38, 99 -> 60), weights
  stay, time falls about 32%. No lift moves in those weeks (25% of sessions
  are holds), which is a quarter off the fastest a lift can climb (item 1).
  Beginners and 2-day plans get none.
- **Evidence:** no trial shows a scheduled deload beating continuous training.
  Coleman 2024: no growth benefit and less strength from a week off; the 2026
  Sci Rep trial: neither harm nor benefit in untrained men. Practice is every
  5.6 +/- 2.3 weeks (Rogerson 2024), by people training harder than a plan at
  9-17 fractional sets and 2+ reps in reserve. The recipe (fewer sets, same
  weights) matches the Delphi consensus and the survey. Lift4 (9) declined
  every sixth week because "no evidence separates it from every fourth, and
  changing the 4 touches about ten readers of weekNumber": the second reason
  is cost, not evidence.
- **Verdict:** recipe DEFENSIBLE HEURISTIC; cadence WEAK.
- **Who:** every intermediate on 3+ days.
- **Change:** every sixth trained week, or none scheduled and the existing
  "Take a lighter week" kept, offered once when two or more lifts came down
  inside a fortnight. Let a lift that hits its top in a lighter week step.
  Expected: about 3% more yearly volume at every sixth week, 10% with none
  scheduled, and a faster climb; no known cost.
- **Product:** Hevy, Strong and Fitbod schedule none; RP Hypertrophy ends
  each 4-6 week block with one, at much higher volumes (memory only).
- **Confidence:** medium. The evidence is thin both ways; the burden sits
  with the rule that takes training away.

### 7. Support my running is the strength plan, with 13-20 leg-lift sets a week

- **Decision:** Lift4 (4) and (10), Eng1 call 4; decisions.md L13 ("Measuring",
  never run). **Reopens Lift4 (4) for this goal.**
- **Measured:** with no race set, the running goal's plan is Get stronger's in
  240 of 240 setups: the same lifts, order, sets, reps and first weights
  (4 days x 60: quads 10 direct, hamstrings 17 one for one).
  A half-marathon build, intermediate: 2 lift days 13 leg-lift sets a week,
  9 through the build (a third off, now the default with a race), 8 in the two
  lighter weeks, 4 in race week, 8 the week after; 3 lift days 20 -> 14 -> 12
  -> 4. With no race, nothing is trimmed. On 2 lift days with 3 runs, 24 of 29
  lift sessions fell inside 24 hours after a long or hard run (1 of 43 on 3
  lift days): the layout, which Eng1 call 1 defers to after launch.
- **Evidence:** runners gain economy from heavy, low-volume leg work, 2
  sessions a week, 3-6 reps at 80%+, about 4-8 hard leg sets a week
  (lifting-evidence section 3; Blagrove 2018; Llanos-Lagos 2024); heavy legs
  raise running cost for 24-48 hours (Doma 2019); small lower-body
  interference in men (Huiberts 2024, verified). The mains at 3 x 5 fit. The
  volume does not: even trimmed it is above that band.
- **Verdict:** WEAK (the goal has no design of its own); the race weeks
  themselves are SUPPORTED in direction.
- **Who:** hybrids, and anyone who picks Support my running.
- **Change:** this goal caps leg lifts at two a session all year (a squat or
  hinge at 3 x 5, one single-leg or hinge lift at 2-3 sets, then calves):
  6-9 sets a week on 2 days, and the freed minutes go to the upper body or
  the session ends early. Keep the race weeks as built.
- **Confidence:** medium.

### 8. The volume count (one for one) is the least supported of the three, and the card can no longer say anything

- **Decision:** ADR-0010 and its 2026-10-07 addendum (A1), ADR-0013 (3) and
  (4); Lift21 call 6 asked for the half count and it was not built.
  **Reopens ADR-0010 / A1.**
- **Measured:** one for one, a 6-day 75-minute week reads biceps 36, triceps
  36, upper back 31 against ceilings of 20, 20 and 18, with 12, 12 and 4
  direct. A 3-day hour reads biceps 10 and triceps 11 with no direct set at
  all. Against the app's own bands, an intermediate's Build muscle plan is
  under a floor in 19 of 20 full-gym setups and over a ceiling in 5; a
  beginner's over in 13. ADR-0013 then widens each band to whatever a first
  plan holds, so an untouched plan never reads low or high: the card cannot
  tell the 3-day lifter their arms get nothing, or the 6-day lifter about 36.
- **Evidence:** Pelland (verified): "distinguishing between direct and
  indirect sets appears essential"; the fractional count fits growth and
  strength best. ADR-0010's reason for one for one is that the bands were
  published that way, but those per-muscle bands are a coaching convention,
  not a measurement (lifting-evidence grades them [C]).
- **Verdict:** CONTRADICTED on the count; the bands are DEFENSIBLE HEURISTIC
  at best.
- **Change:** now that no band shapes a plan (ADR-0013), the flip is
  display-only and cheap: count an indirect set half, show direct sets beside
  it, and judge on one plain scale from Pelland's curve (under 4 little, 4-10
  some, 10-20 plenty, over 20 a lot for little more). Do not widen to the
  plan's own numbers.
- **Confidence:** medium-high (one large meta-regression, checked).

### 9. Lose fat is Build muscle exactly

- **Decision:** Lift4 (4). **Measured:** identical in 240 of 240 setups
  (lifts, order, sets, reps, first weights). **Evidence:** a deficit blunts
  lean-mass gain, not strength; do not cut volume because of a cut (Murphy &
  Koehler 2022; lifting-evidence section 7). **Verdict:** SUPPORTED. One gap:
  a step each session will miss more in a deficit, and two misses cost 10%;
  not measured here. A cut could hold the weight (reps only) as its default.
  **Confidence:** medium-high.

### 10. Rest by role

- **Decision:** Lift4 (5). **Measured:** 180 s on mains whose target or range
  bottom is 6 or fewer, 150 s other mains, 120 s compounds, 75 s isolations;
  120/90/90/60 on 30-minute plans; 45 s after warm-ups. **Evidence:** 3 min
  beats 1 for strength (Schoenfeld 2016; Grgic 2018); nothing detectable for
  growth past 90 s (Singer 2024). **Verdict:** SUPPORTED for Get stronger;
  DEFENSIBLE and a little generous for Build muscle (see item 4a).

### 11. Rep ranges by role and goal

- **Measured:** Build muscle 6-10 / 8-12 / 10-15 (12-20 small muscles),
  beginners 3 x 8; Get stronger and running 5s / 6-10 / 8-12; General 8-12.
- **Evidence:** growth is load-independent from about 30% to 85% near failure
  (Lopez 2021; Schoenfeld 2017); 80%+ for strength; ACSM 8-12 for general
  fitness. **Verdict:** SUPPORTED, with item 3's gap (nothing under 5).

### 12. Two misses, 10% lighter, a step back each session

- **Decision:** owner call (1). **Evidence:** convention (Madcow, Helms).
  The L4 measurement found nothing better among what it tried.
  **Verdict:** DEFENSIBLE HEURISTIC. Most of the drops it produces come from
  item 2's steps, so fix those first.

### 13. Coming back from a break

- **Measured:** Ease back in takes 10% off after 24 and 38 days and 20% after
  73, one set fewer in week one, then a step a session. Keep my weights kept
  them, and the deadlift and the second squat slot missed (0 in reserve) in
  week one. After
  20% off, a once-a-week lift needs 7 sessions to return: 7-9 weeks.
- **Evidence:** strength holds for 2-4 weeks and returns quickly (Bosquet
  2013; Ogasawara 2013; not re-checked today). **Verdict:** DEFENSIBLE
  HEURISTIC, cautious; the return after a long break is slow for item 1's
  reason.

### 14. First weights

- **Measured (80 kg, Build muscle, 4 days):** man, beginner / intermediate /
  advanced: squat 55x8 / 90x6 / 120x6, bench 35x8 / 57.5x6 / 80x6, deadlift
  67.5x8 / 105x5 / 140x5, press 25x8 / 37.5x8 / 50x8. Woman: 0.75 of that at
  every lift, bodyweight capped at 70 kg (men 90): 62 kg beginner squat
  32.5x8, bench 20x8; a 50 kg beginner's barbell bench and press are replaced
  by dumbbells. Not stated: the mean, capped at 80 kg. Age is not used.
- **Evidence:** the sex gap is larger in the upper body than the lower
  (Nuzzo 2023, verified), so one factor starts a woman's presses relatively
  heavier than her squat. The multiples themselves have no source and have
  never been checked against first sessions.
- **Verdict:** DEFENSIBLE HEURISTIC; UNTESTABLE HERE.
- **Change:** about 0.65 for upper-body lifts and 0.8 for lower; a small
  reduction from 55 years; and log weight lifted against the first guess in
  session one, which is the calibration nobody has. Item 1's finding session
  makes the guess matter much less.

### 15. Smaller things, measured

- **Quads are the least-fed big muscle on long weeks** (L16 Kept): 6 days x
  60: quads 13 fractional against lats 18.5, biceps 18. DEFENSIBLE; a third
  quad lift on a leg day would level it.
- **Stretched ranges on light dumbbells** (L11/F9 Kept): compatible with the
  load evidence up to about 30 reps if taken near failure, which item 1 says
  a literal follower is not. DEFENSIBLE.
- **Session length:** 30-minute days run to 31.5 at most (21.7% over by under
  2 minutes); 75-minute days are under 80% of the time on 27.6% of days;
  no-equipment plans end at a median of 51 minutes for 60 or 75 (accepted
  under Pgm9). The clock's constants (45 s a set, 90 s setup) have never been
  set against saved sessions: UNTESTABLE HERE.
- **A big muscle on fewer than two days:** 112 of 900 loaded-kit plans, all
  at 2 days x 30/45 or 3 days x 30. Time wins over Eng1 call 5.
- **Moving up a level** (Eng1 call 6): beginner to intermediate changes total
  sets by about one a week; what it really does is turn fixed reps into
  ranges and add lighter weeks, which slows the climb. The offer's copy
  should say that.

---

## Every lock, in one line

| Lock                                                      | Verdict                                                      | Note                                  |
| --------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------- |
| Lift1 untrained week moves the calendar, not the block    | DEFENSIBLE                                                   | product logic; no evidence either way |
| Lift2 / Lift4 (1) the plan follows the weight lifted      | SUPPORTED for self-loaders, WEAK alone                       | item 1                                |
| Lift3, 5, 14-16, 18-20 (dating, swaps, kit, units, names) | not evidence questions                                       |                                       |
| Lift4 (4) goals as dials                                  | WEAK for strength and running                                | items 3, 7                            |
| Lift4 (5) time decides volume                             | SUPPORTED mid-range, WEAK at the ends                        | item 5                                |
| Lift4 (5) ranges, effort cue, warm-ups, rest              | SUPPORTED                                                    | items 10, 11                          |
| Lift4 (6) progression                                     | SUPPORTED in form, WEAK in rate                              | items 1, 2                            |
| Lift4 (7) misses, owner call (1)                          | DEFENSIBLE                                                   | item 12                               |
| Lift4 (7) half-miss after a hard run (A9, L18)            | DEFENSIBLE (labelled assumption; 0-3 lowerings a season)     |                                       |
| Lift4 (9) lighter weeks, owner call (2)                   | recipe DEFENSIBLE, cadence WEAK                              | item 6                                |
| Lift4 (10) race weeks, leg trim; Eng1 call 4              | SUPPORTED in direction                                       | item 7                                |
| Lift4 (11) break                                          | DEFENSIBLE                                                   | item 13                               |
| Lift4 (13) owner call (3) no per-muscle easing            | DEFENSIBLE                                                   | no evidence for it                    |
| Lift6 / ADR-0013 (2) pulling at 0.7 of pressing           | DEFENSIBLE (convention)                                      |                                       |
| Lift7 re-fit as warm-ups grow                             | SUPPORTED by its own measurement                             |                                       |
| Lift8 named lift leads, second hinge an RDL               | SUPPORTED (lift done first gains most strength) / DEFENSIBLE |                                       |
| Lift9-12, 17                                              | superseded by Lift21 for new plans                           |                                       |
| Lift13, Eng1 call 3 legs off the long run's eve           | SUPPORTED (Doma 2019)                                        |                                       |
| Lift21 fewer lifts, never thinner                         | DEFENSIBLE; WEAK on 2-3 days                                 | item 4                                |
| Lift22 pairs at 30 and 45 only                            | DEFENSIBLE; extend                                           | item 4                                |
| ADR-0010 one for one                                      | CONTRADICTED                                                 | item 8                                |
| ADR-0013 bands judge, widened to the plan                 | WEAK (the card goes mute)                                    | item 8                                |
| Eng1 call 5 frequency                                     | SUPPORTED as a rule; not delivered on short plans            | items 4, 15                           |
| Eng1 calls 6-9                                            | DEFENSIBLE                                                   | item 15                               |
| Pgm8 L3 heavier and lighter days                          | supported by evidence, then removed by Lift21 call 7         | item 3                                |
| decisions F4/L4, F9/L11, F12/L16, F23, L5                 | items 2, 1, 15, 12, 15                                       |                                       |

## What the evidence says the engine gets right

- Twice a week for the big muscles as a default, once for the small.
- Rep ranges by role, and growth work across 6-20 reps.
- 2 reps to spare on compounds, the last set to the limit on isolations.
- Three minutes for heavy sets; warm-up ramp with a heavy single-digit set.
- The main lift first in its day.
- Volume kept in a cut, and no promise of muscle on Lose fat.
- No lighter weeks for beginners; lighter weeks cut sets and keep weights.
- Race weeks: lighter legs through the build, no lifting two days out, a
  light week after; legs off the eve of the long run.
- Middle-of-the-road plans (3-5 days, 45-60 minutes) land on 9-17 fractional
  sets for chest, back and legs.
- Double progression as a form; holding on a first miss.
- Starting conservatively is the safe side of the error, if something then
  closes the gap.

## What could not be checked

- How real people behave: whether they add weight unprompted, read the range,
  or stop at the row's number. Items 1 and 2 turn on it. Production data
  would settle it in a day (first-session weight lifted against the guess;
  share of sessions at the prefilled reps).
- Growth outcomes: the simulator has no size model, so every growth claim
  rests on the literature, not on a run.
- Recovery at 100+ sets a week, and whether anyone finishes those sessions.
- The session clock against real session lengths.
- Full texts: only abstracts were read today. Figures quoted from Pelland
  (0.73 / 1.14, the growth curve, 0.38-0.39) are as lifting-evidence.md
  records them from the preprint; the published 2026 version was not
  compared line by line. Bosquet, Ogasawara, Doma, Blagrove, Llanos-Lagos,
  Schoenfeld 2016 and Lopez were not re-checked today.
- The reference apps: every statement about them is from memory.
- Deficit effects on progression, age, and kits other than full gym in the
  season simulations (plans were measured for all four kits; seasons only on
  a full gym).
- Eng1 call 1 (one week layout) is not built, so hybrid day placement was
  measured only as it stands.
