/**
 * Swap for today moves the new exercise's last weight to the slot's reps,
 * as Add exercise and Train's Replace do (`lastLoadFor`). It took the last
 * weight at the slot's reps as it was: a deadlift last done 3 x 5 at
 * 105 kg in a Romanian deadlift's 3 x 8 slot started at 105 kg x 8, and in
 * a leg curl's 10-rep slot at 105 kg x 10 (engine audit, 30 November 2026,
 * S2).
 */
import { describe, it, expect } from "vitest";
import { keptSwap, swappedForToday } from "../sessionSwap";
import { resetToBaseSets } from "../programEngine";
import { scaleLoadForReps } from "../represcribe";
import { normalizeExercise, type ProgramExercise } from "../programTypes";
import { lbToKg } from "@/lib/weightUnits";

const slot = (over: Partial<ProgramExercise>): ProgramExercise =>
  normalizeExercise({
    name: "Romanian Deadlift",
    exerciseId: "romanian-deadlift",
    instanceId: "rdl",
    movementCategory: "hip_dominant",
    sets: 3,
    reps: 8,
    baseReps: 8,
    repRangeMax: 12,
    weight: 67.5,
    progressionType: "double",
    ...over,
  } as ProgramExercise);
const deadliftLastTime = [5, 5, 5].map((reps) => ({ weight: 105, reps }));

describe("Swap for today", () => {
  it("moves the last weight to the slot's reps", () => {
    const swapped = swappedForToday(slot({}), "deadlift", {
      lastWeight: 105,
      lastSets: deadliftLastTime,
    });
    expect(swapped.reps).toBe(8);
    expect(swapped.weight).toBe(scaleLoadForReps(105, 5, 8));
    expect(swapped.weight).toBeLessThan(105);
    const curlSlot = swappedForToday(
      slot({ exerciseId: "seated-leg-curl", reps: 10, baseReps: 10 }),
      "deadlift",
      { lastWeight: 105, lastSets: deadliftLastTime }
    );
    expect(curlSlot.weight).toBe(scaleLoadForReps(105, 5, 10));
  });

  it("never adds load for fewer reps than last time", () => {
    const swapped = swappedForToday(
      slot({ reps: 3, baseReps: 3 }),
      "deadlift",
      {
        lastWeight: 105,
        lastSets: deadliftLastTime,
      }
    );
    expect(swapped.weight).toBe(105);
  });

  it("keeps a bodyweight lift's added load as it was last lifted", () => {
    const swapped = swappedForToday(slot({}), "pull-ups", {
      lastWeight: 10,
      lastSets: [5, 5, 5].map((reps) => ({ weight: 10, reps })),
    });
    expect(swapped.weight).toBe(10);
  });
});

/* The week after a marathon a leg lift is at half weight, with the plan's
   stashed behind it. The swap was worked out from the half, and kept, it
   lost the rest for good. */
describe("Swap for today, where the plan has the lift lighter", () => {
  const plain = slot({ weight: 100 });
  const full = swappedForToday(plain, "deadlift", {}).weight;

  it("is as much lighter as the slot, with its own full weight behind it", () => {
    const light = slot({ weight: 50, preDeloadWeight: 100 });
    const swapped = swappedForToday(light, "deadlift", {});
    expect(swapped.preDeloadWeight).toBe(full);
    expect(swapped.weight).toBeLessThanOrEqual(full * 0.55);
    // Kept in the plan, the lighter week's end gives it back.
    expect(
      resetToBaseSets([{ exercises: [keptSwap(light, swapped)] }] as never)[0]
        .exercises[0]
    ).toMatchObject({ exerciseId: "deadlift", weight: full });
  });

  it("climbs back to its own weight in the weeks after", () => {
    const back = slot({
      weight: 90,
      lowered: {
        exerciseId: "romanian-deadlift",
        from: 100,
        unit: "kg",
        target: 8,
        shown: true,
        rested: "race",
      },
    });
    const swapped = swappedForToday(back, "deadlift", {});
    expect(swapped.weight).toBeLessThan(full);
    expect(swapped.lowered).toMatchObject({
      exerciseId: "deadlift",
      from: full,
      rested: "race",
    });
  });
});

/* Audit H18 (1 December 2026): Swap for today was the one move of a load
   to new reps not put on the lift's kit (`lighterOnTheKit`), and it took
   its unit from the profile's body weight: a bench last done on the empty
   bar came back under it, a dumbbell off the rack, an lb lifter with no
   body weight on kg steps, and a hold's slot took a deadlift's last weight
   for twice its reps. */
describe("Swap for today, on the lift's kit (Lift5, Lift18)", () => {
  const tenReps = slot({ reps: 10, baseReps: 10, repRangeMax: undefined });
  const done = (weight: number, reps: number) =>
    [1, 2, 3].map(() => ({ weight, reps }));

  it("never puts a barbell under the bar", () => {
    // 20 kg x 5 for 10 reps: 17.5 kg by one 2.5 kg step.
    const swapped = swappedForToday(tenReps, "bench-press", {
      lastSets: done(20, 5),
    });
    expect(swapped.weight).toBe(20);
  });

  it("puts a dumbbell on the rack", () => {
    // 8 kg x 6 for 10 reps: 7.2 kg by Epley, 7 on the rack (was 7.5).
    const swapped = swappedForToday(tenReps, "db-bench", {
      lastSets: done(8, 6),
    });
    expect(swapped.weight).toBe(7);
  });

  it("steps on small plates where the plan has them", () => {
    const sevenReps = slot({ reps: 7, baseReps: 7, repRangeMax: undefined });
    const last = { lastSets: done(60, 5) };
    expect(swappedForToday(sevenReps, "deadlift", last).weight).toBe(57.5);
    expect(
      swappedForToday(sevenReps, "deadlift", { ...last, smallPlates: true })
        .weight
    ).toBe(56.25);
  });

  it("lands an lb lifter's weight on their kit with no body weight known", () => {
    // 135 lb x 5 for 10 reps: 118.1 lb, 120 on the lb bar (was 52.5 kg,
    // 115.7 lb).
    const swapped = swappedForToday(tenReps, "bench-press", {
      lastSets: done(lbToKg(135), 5),
      unit: "lbs",
    });
    expect(swapped.weight).toBeCloseTo(lbToKg(120), 6);
  });

  it("moves the new lift's last weight to the reps a hold's slot takes", () => {
    // A plank's slot holds for seconds; a deadlift in it takes 10 reps,
    // and its last 140 kg x 5 comes down to them (was 140 kg x 10).
    const plank = slot({
      name: "Plank",
      exerciseId: "plank",
      movementCategory: "core",
      repUnit: "seconds",
      reps: 30,
      baseReps: 30,
      repRangeMax: undefined,
      weight: 0,
      progressionType: "linear",
    });
    const swapped = swappedForToday(plank, "deadlift", {
      lastWeight: 140,
      lastSets: done(140, 5),
    });
    expect(swapped).toMatchObject({ reps: 10, baseReps: 10 });
    expect(swapped.repUnit).toBeUndefined();
    expect(swapped.weight).toBe(122.5);
  });

  it("enforces safety floors on dumbbell, easy-bodyweight, and floor-deadlift swaps", () => {
    const heavyMain = slot({
      name: "Bench Press",
      exerciseId: "bench-press",
      movementCategory: "horizontal_push",
      sets: 4,
      baseSets: 4,
      reps: 5,
      baseReps: 5,
      repRangeMax: undefined,
      weight: 100,
      progressionType: "linear",
    });

    const dbSwap = swappedForToday(heavyMain, "db-bench", {
      lastSets: done(30, 5),
    });
    expect(dbSwap.reps).toBe(5);
    expect(dbSwap.baseReps).toBe(5);

    const bwSwap = swappedForToday(heavyMain, "push-ups");
    expect(bwSwap.reps).toBe(8);
    expect(bwSwap.baseReps).toBe(8);

    const dlSwap = swappedForToday(heavyMain, "deadlift", {
      lastSets: done(140, 5),
    });
    expect(dlSwap.sets).toBe(3);
    expect(dlSwap.baseSets).toBe(3);

    const keptDl = keptSwap(heavyMain, dlSwap);
    expect(keptDl.sets).toBe(3);
    expect(keptDl.baseSets).toBe(3);
  });
});
