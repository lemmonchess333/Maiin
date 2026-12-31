/**
 * What the story may never do, whatever was logged: claim a lift went up
 * on a lighter bar, count more than it compared, or name a day that has
 * not come.
 */
import { it, expect } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { account, lifted, ran, storyDay } from "@/test/storyAccount";
import { liftsMoved, progressStory } from "../progressStory";
import { storyWords } from "../progressStoryWords";

const LIFTS = ["Bench Press", "Barbell Row", "Barbell Squat"];
const session = fc.record({
  daysAgo: fc.integer({ min: 0, max: 100 }),
  sets: fc.array(
    fc.tuple(
      fc.constantFrom(...LIFTS),
      fc.integer({ min: 8, max: 60 }).map((n) => n * 2.5),
      fc.integer({ min: 1, max: 15 })
    ),
    { minLength: 1, maxLength: 3 }
  ),
});
const outing = fc.record({
  daysAgo: fc.integer({ min: 0, max: 100 }),
  km: fc.integer({ min: 2, max: 21 }),
  pace: fc.integer({ min: 260, max: 420 }),
});

it("claims only what the sessions support", () => {
  assertProperty(
    fc.property(
      fc.array(session, { maxLength: 40 }),
      fc.array(outing, { maxLength: 40 }),
      (sessions, outings) => {
        const input = account({
          workouts: sessions.map((s) => lifted(s.daysAgo, s.sets)),
          runs: outings.map((r, i) =>
            ran(r.daysAgo, r.km, r.pace, { id: `run-${i}` })
          ),
        });
        const story = progressStory(input);
        if (sessions.length + outings.length === 0) {
          expect(story).toBeNull();
          return;
        }
        expect(story!.liftsUp).toBeLessThanOrEqual(story!.liftsCompared);
        expect(story!.lastDate <= storyDay(0)).toBe(true);
        for (const lift of story!.lifts) {
          if (lift.direction !== "up") continue;
          expect(lift.now.weight).toBeGreaterThanOrEqual(lift.before.weight);
          expect(lift.now.date > lift.before.date).toBe(true);
          expect(
            lift.now.weight > lift.before.weight ||
              lift.now.reps > lift.before.reps
          ).toBe(true);
        }
        const run = story!.run;
        if (run?.kind === "easyPace")
          expect(run.paceSecPerKm).toBeLessThan(run.beforePaceSecPerKm);
        if (run?.kind === "longest")
          expect(run.distanceM).toBeGreaterThan(run.beforeDistanceM);
        const words = storyWords(story!, {
          lift: "kg",
          distance: "km",
          bodyWeight: "kg",
          todayKey: storyDay(0),
        });
        expect(words.headline.map((p) => p.text).join("")).not.toBe("");
        expect(`${words.evidence} ${JSON.stringify(words.rows)}`).not.toMatch(
          /NaN|undefined|Infinity|null\b(?!,"(?:to|href)")/
        );
      }
    )
  );
});

it("takes no lift off the count for one easy day", () => {
  assertProperty(
    fc.property(fc.array(session, { minLength: 1, maxLength: 40 }), (days) => {
      const workouts = days
        // Today's own session is the easy one, added below.
        .filter((s) => s.daysAgo > 0)
        .map((s) => lifted(s.daysAgo, s.sets));
      const up = (list: typeof workouts) => {
        const { changes, sinceFirst } = liftsMoved(list, storyDay(0));
        // A first month is judged from its first session, so a second
        // session can move it to the four weeks before.
        return sinceFirst
          ? []
          : changes.filter((l) => l.direction === "up").map((l) => l.name);
      };
      const easy = lifted(
        0,
        LIFTS.map((name) => [name, 5, 1] as const)
      );
      expect(up([...workouts, easy])).toEqual(
        expect.arrayContaining(up(workouts))
      );
    })
  );
});
