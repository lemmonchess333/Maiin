/**
 * A Tropos file and the account it came from: whichever of a day's sessions
 * were deleted since, bringing the file in adds only what is gone, and
 * nothing the second time.
 */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import { propertyOptions } from "@/test/property";
import { savedWorkoutDoc } from "@/test/sessionFixtures";
import { exportWorkoutsCSV } from "@/lib/export";
import { importWorkoutsCsv } from "@/lib/workoutCsvImport";

const LIFTS = {
  "bench-press": "Bench Press",
  deadlift: "Deadlift",
  "my-lift": "=Sled, heavy",
} as const;
type LiftId = keyof typeof LIFTS;

/** Few weights and few reps, so one session often holds another's sets. One
 *  is 80 lb, as someone who lifts in pounds saves it. */
const set = fc.record({
  weightKg: fc.constantFrom(60, 80, 36.28738961),
  reps: fc.integer({ min: 1, max: 3 }),
});
const session = fc.record({
  /** Whether it is still in the account when the file comes in. */
  kept: fc.boolean(),
  lifts: fc.array(
    fc.record({
      id: fc.constantFrom<LiftId[]>("bench-press", "deadlift", "my-lift"),
      sets: fc.array(set, { minLength: 1, maxLength: 4 }),
    }),
    { minLength: 1, maxLength: 3 }
  ),
});

/** Every set in the account: the lift, the weight and the reps. */
async function setsSaved(): Promise<string[]> {
  const [, ...rows] = (await exportWorkoutsCSV("u-1")).split("\n");
  return rows
    .map((row) => {
      const [, , exercise, , weight, reps] =
        /^([^,]*),("[^"]*"|[^,]*),(\d+),([\d.]+),(\d+),/.exec(row)!;
      return `${exercise} ${Math.round(Number(weight) * 100) / 100} x ${reps}`;
    })
    .sort();
}

describe("a Tropos file brought back into its own account", () => {
  it("adds what was deleted since, once, and never a set that is there", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(session, { minLength: 1, maxLength: 3 }),
        async (sessions) => {
          const docs = sessions.map(({ kept, lifts }, i) => ({
            kept,
            path: `users/u-1/workouts/w${i}`,
            data: savedWorkoutDoc("2026-10-01", {
              exercises: lifts.map(({ id, sets }) => ({
                exerciseId: id,
                exerciseName: LIFTS[id],
                category: "Chest",
                caloriesBurned: 0,
                sets: sets.map((one, n) => ({ ...one, setNumber: n + 1 })),
              })),
            }),
          }));
          const seed = (of: typeof docs) => {
            resetFirestore();
            seedFirestore(
              Object.fromEntries(of.map(({ path, data }) => [path, data]))
            );
          };
          seed(docs);
          const before = await setsSaved();
          const file = await exportWorkoutsCSV("u-1");
          seed(docs.filter(({ kept }) => kept));

          const { different } = await importWorkoutsCsv("u-1", file);
          const after = await setsSaved();
          if (different) {
            const spare = [...before];
            for (const one of after) {
              expect(spare).toContain(one);
              spare.splice(spare.indexOf(one), 1);
            }
            expect(spare).not.toEqual([]);
          } else expect(after).toEqual(before);

          expect(await importWorkoutsCsv("u-1", file)).toMatchObject({
            importedCount: 0,
            different,
          });
        }
      ),
      propertyOptions()
    );
  });
});
