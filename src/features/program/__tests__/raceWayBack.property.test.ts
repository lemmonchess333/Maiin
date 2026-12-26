/**
 * The way back to a leg lift's own weight after a marathon. A session with
 * every set inside its rep range closes half of what is left, so the lift is
 * back within four of them: a step a session took a squat done once a week six weeks, and a
 * deadlift nearly eight, after one week of light legs (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import type { LiftUnit } from "@/lib/liftLoad";
import { easedBack, legBackIn, nextOnTheWayBack } from "../easedBack";
import { loadsTheLegs } from "../easierToday";
import { loadGridFor } from "../loadSteps";
import {
  DEFAULT_PROGRAM_SETTINGS,
  normalizeExercise,
  type ProgramExercise,
  type ProgramState,
} from "../programTypes";
import { applySessionProgression } from "../sessionCompletion";
import { swappedForToday } from "../sessionSwap";

const LIFTS = ["squat", "deadlift", "leg-press", "goblet-squat", "db-rdl"];

const legLift = (over: Partial<ProgramExercise>): ProgramExercise =>
  normalizeExercise({
    name: over.exerciseId ?? "squat",
    exerciseId: "squat",
    instanceId: "leg",
    sets: 3,
    baseSets: 3,
    reps: 5,
    baseReps: 5,
    movementCategory: "knee_dominant",
    progressionType: "linear",
    ...over,
  } as ProgramExercise);

/** How a session goes, and how the person has the plan take it. */
interface Way {
  reps?: number[];
  weight?: number;
  easier?: boolean;
  automatic?: boolean;
  smallPlates?: boolean;
  unit?: LiftUnit;
}

let sessions = 0;
function done(ex: ProgramExercise, way: Way = {}): ProgramExercise {
  const id = `way-back-${sessions++}`;
  const state = {
    settings: {
      ...DEFAULT_PROGRAM_SETTINGS,
      smallPlates: way.smallPlates === true,
      loadUnit: way.unit ?? "kg",
      autoProgression: way.automatic !== false,
    },
    currentPhase: "progression",
    workouts: [
      {
        dayName: "Legs",
        muscles: [],
        completed: false,
        exercises: [ex],
      },
    ],
  } as unknown as ProgramState;
  const reps = way.reps ?? Array.from({ length: ex.sets }, () => ex.reps);
  return applySessionProgression(state, 0, {
    completionId: id,
    date: "2027-05-03",
    ...(way.easier ? { sessionVariant: "easier_today" as const } : {}),
    prescription: { exercises: [ex], progressionBaseline: [ex] },
    setLogs: [
      reps.map((r) => ({
        weight: way.weight ?? ex.weight,
        reps: r,
        completed: true,
      })),
    ],
  }).workouts[0].exercises[0];
}

/** The weights asked for from `ex` on, until it is at its own. */
function climb(ex: ProgramExercise, own: number, way: Way = {}): number[] {
  const asked = [ex.weight];
  let next = ex;
  while (next.weight < own - 1e-6 && asked.length < 60) {
    next = done(next, way);
    asked.push(next.weight);
  }
  return asked;
}

const down = (exerciseId: string, own: number, over: Way = {}) =>
  legBackIn(
    legLift({ exerciseId, weight: own }),
    over.smallPlates === true,
    over.unit ?? "kg"
  );

describe("a leg lift on its way back from a marathon", () => {
  it("is back in three sessions at the owner's weights", () => {
    expect(climb(down("squat", 87.5), 87.5)).toEqual([77.5, 82.5, 85, 87.5]);
    expect(climb(down("deadlift", 122.5), 122.5)).toEqual([
      110, 117.5, 120, 122.5,
    ]);
  });

  it("is back within four, and only climbs, on any kit", () => {
    let climbed = 0;
    assertProperty(
      fc.property(
        fc.constantFrom(...LIFTS),
        fc.double({ min: 25, max: 300, noNaN: true }),
        fc.boolean(),
        fc.constantFrom<LiftUnit>("kg", "lbs"),
        fc.boolean(),
        fc.boolean(),
        (exerciseId, near, smallPlates, unit, easier, automatic) => {
          const grid = loadGridFor(exerciseId, smallPlates, unit);
          const own = grid.nearest(near);
          const way = { smallPlates, unit, easier, automatic };
          const start = down(exerciseId, own, way);
          expect(loadsTheLegs(start)).toBe(true);
          const asked = climb(start, own, way);
          const said = `${exerciseId} ${unit} ${asked.join(" ")}`;
          expect(asked.at(-1), said).toBeCloseTo(own, 3);
          // A tenth of a very heavy lift is over fifteen small plates: one
          // session more.
          const most = smallPlates && own > 170 ? 5 : 4;
          expect(asked.length - 1, said).toBeLessThanOrEqual(most);
          asked.slice(1).forEach((weight, i) => {
            expect(weight, said).toBeGreaterThan(asked[i]);
            expect(weight, said).toBeLessThanOrEqual(own + 1e-6);
            // On the kit, as any weight the plan asks for is.
            expect(grid.nearest(weight), said).toBeCloseTo(weight, 3);
          });
          if (asked.length > 2) climbed++;
        }
      )
    );
    // Not vacuous.
    expect(climbed).toBeGreaterThan(20);
  });

  it("holds after a miss, and goes on with half of what is left", () => {
    const at = done(down("deadlift", 122.5));
    expect(at.weight).toBe(117.5);
    const missed = done(at, { reps: [5, 3, 2] });
    expect(missed.weight).toBe(117.5);
    expect(missed.lowered).toMatchObject({ from: 122.5, rested: "race" });
    expect(done(missed).weight).toBe(120);
  });

  it("takes one step where a set fell short but the session was no miss", () => {
    const slot = legLift({
      exerciseId: "deadlift",
      weight: 122.5,
      reps: 8,
      baseReps: 6,
      repRangeMax: 8,
      progressionType: "double",
    });
    expect(done(legBackIn(slot, false, "kg"), { reps: [8, 7, 5] }).weight).toBe(
      112.5
    );
  });

  it("goes on a step from a weight the person took under the plan's", () => {
    const light = done(down("squat", 87.5), { weight: 50 });
    expect(light.weight).toBe(52.5);
    // And no more than the plan's largest step of its own from there.
    expect(done(light).weight).toBe(60);
  });

  it("is a step a session after a break, and after two misses", () => {
    const eased = easedBack(
      legLift({ exerciseId: "deadlift", weight: 122.5 }),
      0.1,
      false,
      "kg",
      "break"
    );
    expect(climb(eased, 122.5)).toEqual([110, 112.5, 115, 117.5, 120, 122.5]);
    const { rested: _race, ...misses } = down("deadlift", 122.5).lowered!;
    expect(
      climb({ ...down("deadlift", 122.5), lowered: misses }, 122.5)
    ).toHaveLength(6);
  });

  it("goes a step a session past the weight the race found it at", () => {
    const small = { smallPlates: true };
    // Two misses had it at 88.75 kg, from 98.75.
    const missed = legLift({
      exerciseId: "deadlift",
      weight: 88.75,
      lowered: {
        exerciseId: "deadlift",
        from: 98.75,
        unit: "kg",
        target: 5,
        shown: true,
      },
    });
    const back = legBackIn(missed, true, "kg");
    expect(back.lowered).toMatchObject({ from: 98.75, atRace: 88.75 });
    expect(climb(back, 98.75, small)).toEqual([
      80, 85, 87.5, 88.75, 90, 91.25, 92.5, 93.75, 95, 96.25, 97.5, 98.75,
    ]);
    // A break had it at 110, on its way back to 122.5.
    const eased = done(
      easedBack(
        legLift({ exerciseId: "deadlift", weight: 122.5 }),
        0.1,
        false,
        "kg",
        "break"
      )
    );
    expect(eased.weight).toBe(112.5);
    expect(climb(legBackIn(eased, false, "kg"), 122.5)).toEqual([
      100, 107.5, 110, 112.5, 115, 117.5, 120, 122.5,
    ]);
    // Eased and not lifted since, the race takes nothing more off it.
    const waiting = easedBack(
      legLift({ exerciseId: "deadlift", weight: 122.5 }),
      0.1,
      false,
      "kg",
      "break"
    );
    expect(legBackIn(waiting, false, "kg")).toBe(waiting);
  });

  it("takes the next race's step from where that race found it", () => {
    const first = legBackIn(
      legLift({
        exerciseId: "deadlift",
        weight: 110,
        lowered: {
          exerciseId: "deadlift",
          from: 122.5,
          unit: "kg",
          target: 5,
          shown: true,
        },
      }),
      false,
      "kg"
    );
    expect(first.weight).toBe(100);
    // Not lifted since: no second step.
    expect(legBackIn(first, false, "kg")).toBe(first);
    const part = done(first);
    expect(part.weight).toBe(105);
    expect(legBackIn(part, false, "kg")).toMatchObject({
      weight: 100,
      lowered: { from: 122.5, atRace: 110 },
    });
    const past = done(done(done(done(part))));
    expect(past.weight).toBe(115);
    expect(legBackIn(past, false, "kg")).toMatchObject({
      weight: 102.5,
      lowered: { from: 122.5, atRace: 115 },
    });
  });

  it("climbs past it no faster than after two misses, on any kit", () => {
    let past = 0;
    assertProperty(
      fc.property(
        fc.constantFrom(...LIFTS),
        fc.double({ min: 40, max: 250, noNaN: true }),
        fc.integer({ min: 1, max: 6 }),
        fc.boolean(),
        fc.constantFrom<LiftUnit>("kg", "lbs"),
        (exerciseId, near, steps, smallPlates, unit) => {
          const grid = loadGridFor(exerciseId, smallPlates, unit);
          const race = grid.nearest(near);
          let from = race;
          for (let n = 0; n < steps; n++) from = grid.above(from);
          const start = legBackIn(
            legLift({
              exerciseId,
              weight: race,
              lowered: { exerciseId, from, unit: "kg", target: 5, shown: true },
            }),
            smallPlates,
            unit
          );
          const asked = climb(start, from, { smallPlates, unit });
          const said = `${exerciseId} ${unit} ${race}: ${asked.join(" ")}`;
          expect(asked.at(-1), said).toBeCloseTo(from, 3);
          for (const [i, weight] of asked.slice(1).entries()) {
            if (asked[i] >= race - 1e-3) {
              past++;
              expect(weight, said).toBeCloseTo(grid.above(asked[i]), 3);
            } else expect(weight, said).toBeLessThanOrEqual(race + 1e-3);
          }
        }
      )
    );
    expect(past).toBeGreaterThan(50);
  });

  it("never leaves what was lifted, whatever is left", () => {
    assertProperty(
      fc.property(
        fc.constantFrom(...LIFTS, "pull-ups"),
        fc.double({ min: 0, max: 200, noNaN: true }),
        fc.double({ min: 1, max: 100, noNaN: true }),
        fc.boolean(),
        fc.constantFrom<LiftUnit>("kg", "lbs"),
        (id, at, gap, smallPlates, unit) => {
          const from = at + gap;
          const step = (rested?: "race" | "break") =>
            nextOnTheWayBack({ from, rested }, at, true, id, smallPlates, unit);
          expect(step("race")).toBeGreaterThan(at);
          expect(step("race")).toBeLessThanOrEqual(from);
          expect(step("race")).toBeGreaterThanOrEqual(step("break"));
        }
      )
    );
  });

  it("climbs at the same pace in the hands of a lift swapped in each day", () => {
    const slot = done(down("squat", 100));
    const last = (weight: number) =>
      [5, 5, 5].map((reps) => ({
        weight,
        reps,
        lighterThan: { weightKg: 200, reps: 5, climbing: true as const },
      }));
    const next = (weight: number) =>
      swappedForToday(slot, "leg-press", { lastSets: last(weight) }).weight;
    expect(next(180)).toBe(190);
    expect(next(190)).toBe(195);
    expect(next(197.5)).toBe(200);
  });
});
