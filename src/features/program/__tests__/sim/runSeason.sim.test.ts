/**
 * The running simulator (training-engine prompt, Phase 2): the run and
 * hybrid personas live their plans through the app's own run code and its
 * server's (`src/test/sim/runSeason.ts`, driven a day at a time by
 * `liftSeason.ts`), and the suite holds the same three things as the
 * lifting one:
 *
 *   - the app's rules (`Rule`): none broken, or only those listed below,
 *     each with the finding that explains it;
 *   - each persona's trace (`__traces__/run/`), runs and, for a hybrid,
 *     lifts, so any change to what the plan does shows as a diff to read;
 *   - the coaching checks (`runCoaching.ts`, and `liftCoaching.ts` for a
 *     hybrid's lifting), in the same ratchet.
 *
 * The findings are written up in
 * docs/training-engine-2026-10/simulator.md. Seed 1, the base model: the
 * outcome suite (`runOutcomes.sim.test.ts`) runs the other seeds and the
 * harsh model.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { coachingFindings } from "@/test/sim/liftCoaching";
import {
  describeFailure,
  simulateLiftSeason,
  type LiftPersona,
  type Rule,
  type Season,
} from "@/test/sim/liftSeason";
import { liftTrace } from "@/test/sim/liftTrace";
import { runCoachingFindings } from "@/test/sim/runCoaching";
import {
  COUCH_TO_5K_WALKER,
  HALF_ON_3_DAYS,
  RUN_PERSONAS,
  ULTRA_PERSONAS,
} from "@/test/sim/runPersonas";
import { runTrace } from "@/test/sim/runTrace";

const SEED = 1;
/** A year's season takes about a second here; CI's slowest jobs run
 *  several suites at once. */
const TIMEOUT = 60_000;

/**
 * Rules each persona breaks today, by the finding that explains them (the
 * doc has each). Take an entry out with its fix. The running side's
 * (F13, F14, F16, F22) are fixed, and so is what was left of the lifting
 * side's on a hybrid: F10 `below-bar` with Pgm8 L15, which builds the
 * hybrids' 10–15 kg barbell curls as dumbbell curls, and F8 `over-time`
 * with it, as the time fit prices the dumbbell curl's warm-ups when the
 * plan is built and gives the day's squat a set back.
 */
const KNOWN_RULE_FAILURES: Partial<Record<string, readonly Rule[]>> = {};

/**
 * Coaching findings each persona has today; a hybrid's lifting ones carry
 * `lift:`. Take an entry out with its fix. F17's `derived-low` and
 * `easy-nag` came out with Pgm8 R1: the benchmark the app derives comes from
 * a race or a tempo's work, never easy runs, and at seed 1 lands within a
 * VDOT of the runner, so the run summary stopped telling them to slow down.
 *
 * - F15 `under-dose` is gone: since Run24 (2) a plan starts from the
 *   runner's own week where it is above the plan's base.
 * - F18, the plan's shape (running-engine-audit §7): long runs that step
 *   past the single-run guard (`spike`), weeks that jump (`volume-jump`),
 *   long runs over half the week (`long-share`), demanding days back to
 *   back on the longer plans (`back-to-back`), and a 10K's taper that
 *   still cuts over half in one step (`taper-cut`). A new runner's
 *   run-walk weeks, the stepped taper with its long run, the spacing and
 *   two run days for a race took out the rest, and the climb from what was
 *   done took the hybrids' `back-to-back`. Run24 (2), starting the plan
 *   from the runner's own week, took the year-out marathon's and the
 *   half's `long-share`, the 2–3-day hybrids' `taper-cut` and sub-3:30's
 *   `volume-jump`, and gave the 3–4-day hybrids `back-to-back` again:
 *   their own week takes Tuesday's medium-long past the hour beside
 *   Wednesday's quality, and their Tuesday-to-Sunday days leave none
 *   clear (D16 holds it under the hour only beside two quality sessions).
 *   Run24 (4)'s time trials, which take a quality week in five and so move
 *   the quality ladder, gave sub-3:30 and the 2-3-day hybrids a
 *   `volume-jump` back (the week after a cutback, 28% and 26% over it)
 *   and the hybrids their `taper-cut`. Run24 (5), the session library in
 *   the plan, took the 2-3-day hybrids' out again: their cutback holds
 *   3 × 2 km at 10K pace where it held 4 × 1 km, so the week after it is
 *   within a quarter of it, 166 minutes after 139 where it was 163 after
 *   129 (`volume-jump`), and the 10K's own sharpener, 4 × 1 km at 10K pace,
 *   holds their first taper week at 94 minutes of the build's 180, where
 *   8 × 400 m held 90 of 182 (`taper-cut`). Sub-3:30 kept its
 *   `volume-jump` with a second quality day until B6: a week whose long run
 *   holds race-pace blocks has one session beside it, and is shorter.
 * - F4 `lift:misses`: the lifting side's, on a hybrid.
 *
 * Since 24 December 2026 a new plan's lifts sit no further in a row than
 * they must (`withLiftsSpaced`), so three lifts and four runs run Tuesday
 * and Thursday where they ran Tuesday and Wednesday. The medium-long and the
 * quality are a day apart, and the year-out marathon's and the 3-4-day
 * hybrids' `back-to-back` is gone with them. The strength each season ends on
 * is within half a point of what it was, and the race within seconds.
 */
const KNOWN_COACHING: Partial<Record<string, readonly string[]>> = {
  "couch-to-5k": ["spike", "volume-jump"],
  "half-3-days": ["spike", "volume-jump"],
  /* C1: a runner of 63 at 8:22 /km, on their own pace from the second week.
     The long run climbs a rung a week, each past the single-run guard, and
     the week after a cutback is over a quarter on it, as every race plan's
     are. */
  "older-half-runner": ["spike", "volume-jump"],
  "sub-3-30": ["spike"],
  "fit-short-runway": ["spike"],
  "sick-six-weeks": ["spike", "volume-jump"],
  "new-runner-marathon": ["long-share", "spike", "volume-jump"],
  // The spaced week moves the holds: the squat's, which Eng1 call 9 brought,
  // is gone here. Spacing the lifts around actual hard days has also
  // cleared the bench hold on hybrid-3-4-trim.
  "year-out-marathon": ["spike", "volume-jump"],
  /* C2: a marathon and the half after it, both on the ladder every race plan
     climbs. */
  "half-after-marathon": ["spike", "volume-jump"],
  "hybrid-3-4-trim": ["spike", "volume-jump"],
  "hybrid-3-4-no-trim": ["spike", "volume-jump"],
  /* B2: a step-back week gives up its faster run, so the week after it is
     over a quarter on it. */
  "hybrid-2-3-trim": ["lift:misses:overhead-press", "spike", "volume-jump"],
  "hybrid-2-3-no-trim": ["lift:misses:overhead-press", "spike", "volume-jump"],
  /* Run24 (3): a plan with no race date, build to 10K on four runs. Its
     long run climbs a 2 km rung at a time from the runner's own 8 km to
     the goal's 12 (Run24 (6)'s ladder), each rung past the single-run
     guard, as every race plan's are (`spike`). */
  "build-10k-no-date": ["spike"],
  /* The owner's own set-up (R5): six run days and six lift days, a
     marathon 25 weeks out from about 3 km a run. The long run climbs a rung
     a done week from their 25 minutes, at the pace of their own runs, each
     rung past the single-run guard (`spike`, Run23's one-rung steps). On
     25 minutes a week the plan runs two or three of the six days to begin
     with (B2), so the long run is a large share of them (`long-share`).
     From the build it holds one faster session a week, whose time trials
     keep their paces with them, and the taper keeps its long runs.
     Six lift days leave a major group out of some weeks
     (`lift:acsm-coverage`). With the race build's
     leg trim on by default (Eng1 call 4), their Romanian deadlift no longer
     stalls. */
  /* Run26 (2): a 50K over hills on four runs and about five hours a week,
     lifting twice. Its long run climbs a 15-minute rung a week in time on
     feet, each past the single-run guard (`spike`), as every race plan's
     rungs are; the week after each step-back climbs back over a quarter
     on the week before it (`volume-jump`) while it stays under Run24 (6)'s
     15% over the last week that was not one. B5 took its `long-share`: the
     midweek run grew to 75 minutes, up to the week they run now. Its two
     back-to-back weekends are the pair the plan holds on purpose, which
     `back-to-back` leaves out. */
  "trail-50k": ["spike", "volume-jump"],
  /* Run26 (2): a flat 100K on five runs. Its rungs, in kilometres in the
     rolling base and in time on feet in the block, each pass the
     single-run guard (`spike`). Its back-to-back weeks hold the
     medium-long under the hour where no weekday is clear of the weekend,
     so Monday is not one more demanding day after it. B5's `volume-jump`:
     its base weeks hold the 330 minutes they run now, so the week after a
     cutback is over a quarter on it, as every race plan's are, and level
     with the last week that was not one. */
  "road-100k": ["spike", "volume-jump"],
  /* Eng1 call 3: a leg day that slides onto the long run's eve now gives
     the day to a lighter lift. The owner's season reorders from week 7,
     and its Romanian deadlift stall is gone from it. With calls 3, 4 and 9
     together, the race week's one lift is a push day, not the squat day:
     that week leaves the quads and posterior chain out instead of the
     chest and shoulders (`lift:acsm-coverage`), and with no race-week
     squat at half weight to break it, the squat's 87.5 kg × 10, held
     through the trimmed build, the taper and the weeks after the race,
     reads as one run of held weeks (`lift:stall:squat`).
     H3: the week after the race now opens on upper-body days and its squat
     is at half weight, which breaks that run.
     With the new run spacing, the deadlift holds at 120 kg x 6 through
     the trimmed build and taper. Only one set of each pair is at the
     target load, so the programmed back-off does not justify an increase.
     It climbs again after race recovery. Keep the detector and evidence
     rules intact, and remove this key when the hold clears. */
  "owner-marathon": [
    "lift:acsm-coverage:posterior",
    "lift:acsm-coverage:quads",
    "lift:stall:deadlift",
    "long-share",
    "spike",
    "volume-jump",
  ],
};

const seasons = new Map<string, Season>();
function seasonOf(persona: LiftPersona, weeks: number): Season {
  let season = seasons.get(persona.name);
  if (!season) {
    season = simulateLiftSeason(persona, { weeks, seed: SEED });
    seasons.set(persona.name, season);
  }
  return season;
}

const lifts = (persona: LiftPersona) => persona.tracked.length > 0;

describe.each(
  [...RUN_PERSONAS, ...ULTRA_PERSONAS].map((p) => [p.persona.name, p] as const)
)("%s", (name, { persona, weeks }) => {
  it(
    "keeps the app's rules, or only the ones known broken",
    () => {
      const season = seasonOf(persona, weeks);
      const known = KNOWN_RULE_FAILURES[name] ?? [];
      const fresh = season.failures
        .filter((f) => !known.includes(f.rule))
        .slice(0, 10)
        .map((f) => describeFailure(season, f));
      expect(fresh).toEqual([]);
      // A known failure that no longer happens: take it out of the list.
      const broken = new Set(season.failures.map((f) => f.rule));
      expect(known.filter((rule) => !broken.has(rule))).toEqual([]);
    },
    TIMEOUT
  );

  it(
    "does what its trace says",
    async () => {
      const season = seasonOf(persona, weeks);
      const text = lifts(persona)
        ? `${runTrace(season, persona)}\n${liftTrace(season, persona.tracked)}`
        : runTrace(season, persona);
      await expect(text).toMatchFileSnapshot(`./__traces__/run/${name}.txt`);
    },
    TIMEOUT
  );

  it(
    "has only the coaching findings known today",
    () => {
      const season = seasonOf(persona, weeks);
      const found = [
        ...runCoachingFindings(season, persona),
        ...(lifts(persona)
          ? coachingFindings(season, persona).map((f) => `lift:${f}`)
          : []),
      ].sort();
      expect(found).toEqual([...(KNOWN_COACHING[name] ?? [])].sort());
    },
    TIMEOUT
  );
});

/* E1: the runs of a walk count for the week, and move no stage on. The same
   person running every session is on run-walk 6 by their seventh week. */
it(
  "couch-to-5k-walker stays on the ladder's first stage",
  () => {
    const season = simulateLiftSeason(COUCH_TO_5K_WALKER, {
      weeks: 8,
      seed: SEED,
    });
    const planned = season.runWeeks.flatMap((week) =>
      week.planned.map((run) => run.split(":")[1])
    );
    expect(planned.length).toBeGreaterThan(18);
    expect([...new Set(planned)]).toEqual(["run_walk_1"]);
  },
  TIMEOUT
);

describe("the run simulator", () => {
  it(
    "replays a season exactly from its seed",
    () => {
      const once = simulateLiftSeason(HALF_ON_3_DAYS, { weeks: 6, seed: 7 });
      const again = simulateLiftSeason(HALF_ON_3_DAYS, { weeks: 6, seed: 7 });
      expect(runTrace(again, HALF_ON_3_DAYS)).toBe(
        runTrace(once, HALF_ON_3_DAYS)
      );
    },
    TIMEOUT
  );

  it(
    "draws a different runner from a different seed",
    () => {
      const one = simulateLiftSeason(HALF_ON_3_DAYS, { weeks: 6, seed: 7 });
      const other = simulateLiftSeason(HALF_ON_3_DAYS, { weeks: 6, seed: 8 });
      expect(runTrace(other, HALF_ON_3_DAYS)).not.toBe(
        runTrace(one, HALF_ON_3_DAYS)
      );
    },
    TIMEOUT
  );
});
