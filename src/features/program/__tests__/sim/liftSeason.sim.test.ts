/**
 * The lifting simulator (training-engine prompt, Phase 2): each persona
 * lives 26 weeks through the app's own plan code, one day at a time
 * (`src/test/sim/liftSeason.ts`), and the suite holds three things:
 *
 *   - the app's rules (`Rule`): none broken, or only those listed below,
 *     each with the finding that explains it;
 *   - each persona's trace (`__traces__/`), so any change to what the plan
 *     does shows as a diff to read, and lands with `-u` once read;
 *   - the coaching checks (`liftCoaching.ts`), in a ratchet like
 *     `planSweep.golden.test.ts`'s: today's findings pinned, a new one fails,
 *     and a fix that clears one must take its entry out.
 *
 * The findings are written up in
 * docs/training-engine-2026-10/simulator.md. Seed 1, the base model: the
 * outcome suite (`liftOutcomes.sim.test.ts`) runs the other seeds and the
 * harsh model.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { generateInstanceId } from "@/features/program/programTypes";
import { coachingFindings } from "@/test/sim/liftCoaching";
import { LIFT_PERSONAS, NOVICE_WOMAN } from "@/test/sim/liftPersonas";
import {
  describeFailure,
  simulateLiftSeason,
  type LiftPersona,
  type Rule,
  type Season,
} from "@/test/sim/liftSeason";
import { liftTrace } from "@/test/sim/liftTrace";

const WEEKS = 26;
const SEED = 1;
/** A season takes a tenth of a second here; CI's slowest jobs run several
 *  suites at once. */
const TIMEOUT = 30_000;

/**
 * Rules each persona breaks today, by the finding that explains them (the
 * doc has each). Take an entry out with its fix.
 *
 * None is broken today. F10 `below-bar` went with Pgm8 L15, which builds a
 * new plan's barbell lift whose first weight would be under the 20 kg bar
 * as its dumbbell version (the curls, skull crushers and weak lifters'
 * presses it found). F8 `over-time` went with Lift7: a day whose lifts'
 * warm-ups grew past its length is re-fitted when the week moves on.
 */
const KNOWN_RULE_FAILURES: Partial<Record<string, readonly Rule[]>> = {};

/**
 * Coaching findings each persona has today. Take an entry out with its
 * fix.
 *
 * - F9 `stall`: a light lift whose next weight is more than 15% heavier
 *   waits at a stretched rep target for the person to pick it up, with
 *   reps to spare (a 10 kg leg curl or calf raise, dumbbells from 10 kg).
 *   The ceiling from Nuzzo 2024's means (Pgm7 A3) is a few reps under
 *   Epley's, so the wait starts sooner, and shows in lifts Epley's let
 *   climb on: a light curl or pushdown at 17 reps, not 20. The dumbbell
 *   curls and presses Pgm8 L15 builds wait the same way (5 kg to 6 kg is
 *   20%), as the barbell ones under the bar did (F2), and so does the
 *   lateral raise a week keeps as the side delts' only lift (Lift9). The
 *   seated leg curl a squat day holds since Lift21 is one more: a
 *   beginner's starts light enough to wait.
 * - F4 `misses`: the plan's steps outrun a lifter who gains slowly or
 *   trains half the planned sessions. The over-55's press is no longer
 *   one: a 15 kg barbell press at her 15 kg 1RM, it is a 5 kg dumbbell
 *   press now (L15). The powerbuilder's squat on Get stronger is one since
 *   Lift21: its four sets of five are all built now, where the time fit
 *   left three, and the fourth is the set that goes. Their 26-week 1RMs
 *   are the same to the half kilo either way.
 * - the six-day lifter's `stall:overhead-press`: his shoulder day's press
 *   is the one lift of his week at four sets, 8 to 12 at 45 kg. A climb
 *   needs all four at the target and the fourth falls two short, so the
 *   plan waits at 45 kg for 11 from June to August. His press 1RM rises
 *   8.8% over the 26 weeks, as the four-day lifters' do.
 *
 * F12 `acsm-size:quads` went with Lift21: a size plan's quads get ten sets
 * a week or more, where the fitted week gave nine.
 */
const KNOWN_COACHING: Partial<Record<string, readonly string[]>> = {
  "novice-man": ["stall:db-curl"],
  "novice-woman": [
    "stall:db-shoulder-press",
    "stall:lateral-raise",
    "stall:seated-calf-raise",
    "stall:seated-leg-curl",
    "stall:standing-calf-raise",
  ],
  "powerbuilder-strength": ["misses:squat"],
  "light-trainer": [
    "stall:db-bench",
    "stall:db-curl",
    "stall:rope-tricep-pushdown",
  ],
  "dumbbell-beginner": [
    "stall:db-rdl",
    "stall:db-row",
    "stall:db-shoulder-press",
    "stall:goblet-squat",
  ],
  "off-sick": ["misses:overhead-press", "stall:db-curl"],
  /* Eng1 call 9: the order is chosen once each day is sized, among the
     builders' rotations, and this season's overhead press now misses (as
     build-plan defect 7's trial found). */
  "advanced-man": ["misses:overhead-press"],
  "over-55": [
    "misses:bench-press",
    "misses:deadlift",
    "stall:db-shoulder-press",
    "stall:lateral-raise",
    "stall:seated-calf-raise",
    "stall:seated-leg-curl",
    "stall:standing-calf-raise",
  ],
};

const seasons = new Map<string, Season>();
function seasonOf(persona: LiftPersona): Season {
  let season = seasons.get(persona.name);
  if (!season) {
    season = simulateLiftSeason(persona, { weeks: WEEKS, seed: SEED });
    seasons.set(persona.name, season);
  }
  return season;
}

describe.each(LIFT_PERSONAS.map((p) => [p.name, p] as const))(
  "%s",
  (name, persona) => {
    it(
      "keeps the app's rules, or only the ones known broken",
      () => {
        const season = seasonOf(persona);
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
        await expect(
          liftTrace(seasonOf(persona), persona.tracked)
        ).toMatchFileSnapshot(`./__traces__/${name}.txt`);
      },
      TIMEOUT
    );

    it(
      "has only the coaching findings known today",
      () => {
        expect(coachingFindings(seasonOf(persona), persona)).toEqual(
          [...(KNOWN_COACHING[name] ?? [])].sort()
        );
      },
      TIMEOUT
    );
  }
);

describe("the simulator", () => {
  it(
    "replays a season exactly from its seed",
    () => {
      const once = simulateLiftSeason(NOVICE_WOMAN, { weeks: 8, seed: 7 });
      const again = simulateLiftSeason(NOVICE_WOMAN, { weeks: 8, seed: 7 });
      expect(liftTrace(again, NOVICE_WOMAN.tracked)).toBe(
        liftTrace(once, NOVICE_WOMAN.tracked)
      );
    },
    TIMEOUT
  );

  it(
    "draws a different person from a different seed",
    () => {
      const one = simulateLiftSeason(NOVICE_WOMAN, { weeks: 8, seed: 7 });
      const other = simulateLiftSeason(NOVICE_WOMAN, { weeks: 8, seed: 8 });
      expect(liftTrace(other, NOVICE_WOMAN.tracked)).not.toBe(
        liftTrace(one, NOVICE_WOMAN.tracked)
      );
    },
    TIMEOUT
  );

  it(
    "leaves the clock and the id source as it found them",
    () => {
      const before = Date.now();
      simulateLiftSeason(NOVICE_WOMAN, { weeks: 1, seed: 1 });
      expect(vi.isFakeTimers()).toBe(false);
      expect(Math.abs(Date.now() - before)).toBeLessThan(60_000);
      expect(generateInstanceId()).not.toMatch(/^novice-woman-1-/);
    },
    TIMEOUT
  );
});
