/**
 * The time a fastest-5K challenge takes from a run, for every run:
 * `fastestEffortSeconds` in functions/lib/challengeBackfill.js, held to the
 * figure the app shows for the same run (`runEffortSeconds`).
 */
import { createRequire } from "node:module";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProperty } from "@/test/property";
import { runEffortSeconds } from "../runEfforts";

const require = createRequire(import.meta.url);
const { fastestEffortSeconds, runChallengeIncrements } =
  require("../../../functions/lib/challengeBackfill.js") as {
    fastestEffortSeconds: (run: unknown, target: number) => number | null;
    runChallengeIncrements: (run: unknown) => { metric: string }[];
  };
const { MAX_RUN_SPEED_MPS } =
  require("../../../functions/lib/sharedCreditBounds.js") as {
    MAX_RUN_SPEED_MPS: number;
  };

const TARGET = 5000;
const counted = (run: unknown) =>
  fastestEffortSeconds(
    runChallengeIncrements(run).find((i) => i.metric === "fastest_effort"),
    TARGET
  );

const effort = fc.record({
  distance: fc.constantFrom(1000, TARGET, 10_000),
  time: fc.oneof(
    fc.double({ min: 0, max: 8000, noNaN: true }),
    fc.constantFrom(-1, 0, Number.NaN, Number.POSITIVE_INFINITY)
  ),
});
const run = fc.record({
  distance: fc.integer({ min: 50, max: 60_000 }),
  duration: fc.integer({ min: 30, max: 20_000 }),
  bestEfforts: fc.array(effort, { maxLength: 4 }),
});

describe("the time a run counts for in a fastest 5K", () => {
  it("is never slower than the whole run, nor faster than anyone runs", () => {
    assertProperty(
      fc.property(run, (r) => {
        const seconds = counted(r);
        const tooFast = r.distance / r.duration > MAX_RUN_SPEED_MPS;
        if (r.distance < TARGET || tooFast) {
          expect(seconds).toBeNull();
          return;
        }
        expect(seconds).toBeLessThanOrEqual(r.duration);
        expect(TARGET / (seconds ?? 0)).toBeLessThanOrEqual(MAX_RUN_SPEED_MPS);
      })
    );
  });

  it("is the time the app shows for that run, wherever that is believable", () => {
    assertProperty(
      fc.property(
        fc.integer({ min: TARGET, max: 42_195 }),
        fc.integer({ min: 420, max: 3000 }),
        fc.integer({ min: 0, max: 9000 }),
        (distance, five, rest) => {
          const r = {
            distance,
            duration: Math.max(five + rest, Math.ceil(distance / 12)),
            bestEfforts: [
              { distance: 1000, time: 200 },
              { distance: TARGET, time: five },
            ],
          };
          expect(counted(r)).toBe(runEffortSeconds(r, TARGET));
        }
      )
    );
  });
});
