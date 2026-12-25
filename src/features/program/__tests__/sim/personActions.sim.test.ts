/**
 * The person's actions (training-engine prompt, Phase 2): people who tap
 * Skip, swap a lift, replace one, take "Easier today", take a lighter week
 * or move a run, each through the command or the choice the app makes of
 * it (`src/test/sim/commands.ts`, `actionPersonas.ts`). The suite holds the
 * same three things as the lifting and running ones: the app's rules
 * (`Rule`), each persona's trace (`__traces__/actions/`) and the coaching
 * checks, in the same ratchet. Seed 1, the base model.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { ACTION_PERSONAS } from "@/test/sim/actionPersonas";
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
import { runTrace } from "@/test/sim/runTrace";

const SEED = 1;
const TIMEOUT = 60_000;

/**
 * Rules each persona breaks today, by the finding that explains them
 * (docs/training-engine-2026-10/simulator.md). Take an entry out with its
 * fix. None is broken today: F10 `below-bar` went with Pgm8 L15 and F8
 * `over-time` with Lift7, and the actions' own (F20 `session-off-grid`,
 * F21 `run-day-card`) are fixed, with the running side's.
 */
const KNOWN_RULE_FAILURES: Partial<Record<string, readonly Rule[]>> = {};

/**
 * Coaching findings each persona has today; a runner's lifting ones carry
 * `lift:`. Take an entry out with its fix. F4 `misses`, F9 `stall`, F12
 * `acsm-size:quads`, F15 `under-dose` and F18's plan shape are the base
 * personas'. Two follow the person's own choice:
 *
 * - `acsm-heavy:bench-press`: the kept swap took the barbell bench out of
 *   the plan in week 3.
 * - `stall:leg-press`: a swap Finish doesn't keep starts each session from
 *   last time's weight, and the app never moves it (Lift4 (11)). Finish
 *   asks to change the plan on the third running (batch 5): this person
 *   keeps theirs, and the one who changes it climbs (below).
 *
 * `acsm-heavy:seated-row` is the replacing row, tracked for the trace: an
 * accessory climbing 6–10 reps, never heavy. One more:
 *
 * - `stall:deadlift` after misses: F23. After one session's last two sets
 *   came down to 132.5 kg, the 5-rep slot starts them there again, under
 *   its 155 kg, and doesn't step until all four go at 155: misses (F4) and
 *   lighter weeks between, March to June. Since Lift11 this persona's
 *   60-minute days hold the deadlift at two sets, and neither it nor the
 *   hack squat waits long enough for the check to see; F23 itself is
 *   unchanged.
 *
 * The easier days' `stall:overhead-press` (F9 on a press under the bar,
 * which an easier session held where it was) went with Pgm8 L15: the
 * press is a 5 kg dumbbell press now, and an easier session takes it to
 * 4 kg, so its plan numbers never sit still for the check's eight
 * sessions, although it still waits at 15 reps.
 *
 * Since Lift21 (one main lift a day, sets by place):
 *
 * - `misses:bench-press` after misses: four sets of five across on the
 *   bench, all built now, and the fourth is the set that goes (F4).
 * - `stall:barbell-row` after misses: the day's first pull takes its
 *   press's four sets, the person loads it past the plan's weight, and the
 *   fourth set is the one that falls a rep short. With a lighter week after
 *   every third miss, every other session of it is an easy one, and the
 *   plan waits at 67.5 kg for 6 from March to May (F4, F9).
 * - the half marathoner's `lift:stall` on the squat, the deadlift and the
 *   Romanian deadlift: a race build holds its leg lifts' numbers, and the
 *   deadlift's own range (5 to 8) reaches its top sooner than 8 to 12 did,
 *   so the wait is long enough for the check to see.
 * - gone: the light trainer's missed press, the swapped squat's
 *   `acsm-size:quads` (F12) and the dumbbell lifter's waiting curl; the
 *   half marathoner's `long-share` and `under-dose`, with the plan started
 *   from their own week (Run24 (2)). Their `volume-jump`, gone with Run24
 *   (6)'s hold of a week to 15% over the last full one, came back with
 *   Run24 (2) and went again with Run24 (4)'s time trials; the hybrid's
 *   lighter week gained `back-to-back`, as the 3-4-day hybrids did: an
 *   hour's medium-long on Tuesday beside Wednesday's quality.
 *
 * Since Run24 (2)'s shorter base for a regular runner above the plan's
 * base (both personas are: their build starts two weeks sooner, and the
 * hybrid's leg trim with it, from plan week 5, was 7):
 *
 * - gone: `hybrid-lighter-week`'s `back-to-back`, its Tuesday hour now 50
 *   minutes under the week's 15% hold, and its `lift:stall` on the
 *   Romanian deadlift.
 * - `half-moves-long-run`'s `volume-jump`: its quality two weeks sooner
 *   climbs a rung higher, so the week after the step-back of week 8 plans a
 *   30-minute tempo where it held a 20, 204 minutes against the step-back's
 *   158 (29%), and 0.5% over the last full week (Run24 (6) holds 15%). The
 *   week after a cutback rising back to the line it stepped back from is
 *   D2's known shape. Gone since A2: the week missed before it makes the
 *   next two a week of easy running and a week with one hard session. Back
 *   since the return is one ramp (`returnWeek.ts`): its steps are larger
 *   than a build's, on the way up to weeks the person has run, and the
 *   second week is over a quarter on the first.
 */
const KNOWN_COACHING: Partial<Record<string, readonly string[]>> = {
  "light-trainer-skips": [
    "stall:db-bench",
    "stall:db-curl",
    "stall:rope-tricep-pushdown",
  ],
  "swaps-bench-keeps": ["acsm-heavy:bench-press"],
  "swaps-squat-today": ["stall:leg-press"],
  "replaces-row": ["acsm-heavy:seated-row", "stall:db-curl"],
  "lighter-after-misses": ["misses:bench-press", "stall:barbell-row"],
  /* Eng1 call 9 moved these both ways, as build-plan defect 7's trial
     found: the deadlift and squat stalls go; bench, Romanian deadlift and
     seated calf raise stalls come, and two demanding runs fall back to
     back (`back-to-back`) on the order the sized days take. The spaced week
     (24 December 2026, `withLiftsSpaced`) puts a day between those runs and
     the seated calf raise stall goes; the back squat and front squat hold
     their numbers through the race build instead, and the squat still ends
     the season where it did (100 to 109.7 kg, was 109.6). */
  "hybrid-lighter-week": [
    "lift:stall:bench-press",
    "lift:stall:front-squat",
    "lift:stall:romanian-deadlift",
    "lift:stall:squat",
    "spike",
    "volume-jump",
  ],
  "half-moves-long-run": ["spike", "volume-jump"],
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

describe.each(ACTION_PERSONAS.map((p) => [p.persona.name, p] as const))(
  "%s",
  (name, { persona, weeks }) => {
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
        const broken = new Set(season.failures.map((f) => f.rule));
        expect(known.filter((rule) => !broken.has(rule))).toEqual([]);
      },
      TIMEOUT
    );

    it(
      "does what its trace says",
      async () => {
        const season = seasonOf(persona, weeks);
        const text = !persona.running
          ? liftTrace(season, persona.tracked)
          : lifts(persona)
            ? `${runTrace(season, persona)}\n${liftTrace(season, persona.tracked)}`
            : runTrace(season, persona);
        await expect(text).toMatchFileSnapshot(
          `./__traces__/actions/${name}.txt`
        );
      },
      TIMEOUT
    );

    it(
      "has only the coaching findings known today",
      () => {
        const season = seasonOf(persona, weeks);
        const found = persona.running
          ? [
              ...runCoachingFindings(season, persona),
              ...(lifts(persona)
                ? coachingFindings(season, persona).map((f) => `lift:${f}`)
                : []),
            ]
          : coachingFindings(season, persona);
        expect([...found].sort()).toEqual(
          [...(KNOWN_COACHING[name] ?? [])].sort()
        );
      },
      TIMEOUT
    );
  }
);

it("a swap put in the plan after three running climbs, and one kept out of it does not", () => {
  const legPress = (name: string) => {
    const { persona, weeks } = ACTION_PERSONAS.find(
      (p) => p.persona.name === name
    )!;
    return seasonOf(persona, weeks).sessions.flatMap((s) =>
      s.lifts.filter((l) => l.exerciseId === "leg-press").map((l) => l.weight)
    );
  };
  const kept = legPress("swaps-squat-today");
  const changed = legPress("swaps-squat-changes-plan");
  expect(new Set(kept).size).toBe(1);
  // The same three sessions, and then the plan's.
  expect(changed.slice(0, 3)).toEqual(kept.slice(0, 3));
  expect(changed).toHaveLength(kept.length);
  expect(changed.at(-1)).toBeGreaterThan(kept.at(-1)!);
});
