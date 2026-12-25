/**
 * A new plan's lifts started from the person's last sessions (TrainWk1
 * step 6): Stop lifting then Add lifting starts a squat last lifted at
 * 130 kg from there, not from a first guess.
 */
import { describe, it, expect } from "vitest";
import {
  ADDED_LIFT_REPS,
  addedLiftWeight,
  lastLoadFor,
  planLoadFor,
  withLastLoads,
  withPlanClimb,
} from "../carriedLoads";
import { addedExerciseWeight, seedStartingLoads } from "../startingLoads";
import { scaleLoadForReps } from "../represcribe";
import { generateProgram } from "../programEngine";
import type { ProgramExercise, WorkoutDay } from "../programTypes";

function lift(
  exerciseId: string,
  reps: number,
  extra: Partial<ProgramExercise> = {}
): ProgramExercise {
  return {
    name: exerciseId,
    exerciseId,
    movementCategory: "knee_dominant",
    sets: 3,
    reps,
    baseReps: reps,
    weight: 90,
    progressionType: "linear",
    lastSuccessfulWeight: 90,
    lastAttemptedWeight: 90,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    ...extra,
  } as ProgramExercise;
}

const day = (...exercises: ProgramExercise[]) => [
  { dayName: "Full Body A", exercises } as unknown as WorkoutDay,
];

describe("withLastLoads", () => {
  it("starts a lift from the weight its last session followed, at the plan's reps", () => {
    const last = new Map([
      [
        "squat",
        [
          { weightKg: 130, reps: 5 },
          { weightKg: 130, reps: 5 },
          { weightKg: 130, reps: 4 },
          { weightKg: 110, reps: 8 },
        ],
      ],
    ]);
    const [squat] = withLastLoads(day(lift("squat", 8)), last)[0].exercises;
    // 130 for 4 (the fewest at it), moved to 8 reps: less, on the plates.
    expect(squat.weight).toBe(scaleLoadForReps(130, 4, 8));
    expect(squat.weight).toBe(117.5);
    expect(squat.lastSuccessfulWeight).toBe(117.5);
    expect(squat.lastAttemptedWeight).toBe(117.5);
  });

  it("starts a lift last done in a lighter week from its own weight", () => {
    const race = { weightKg: 50, reps: 8 };
    const at = (lighterThan: object, reps = 8) =>
      lastLoadFor(
        lift("squat", 8),
        8,
        new Map([
          [
            "squat",
            [
              {
                ...race,
                reps,
                lighterThan: { weightKg: 100, reps: 8, ...lighterThan },
              },
            ],
          ],
        ])
      );
    expect(at({})).toBe(100);
    expect(at({}, 5)).toBe(100);
    expect(at({ climbing: true })).toBe(100);
    // Short of its reps on the way back up: what was lifted.
    expect(at({ climbing: true }, 6)).toBe(scaleLoadForReps(50, 6, 8));
  });

  it("keeps the weight for fewer reps than last time, and never adds any", () => {
    const last = new Map([["squat", [{ weightKg: 100, reps: 10 }]]]);
    const [squat] = withLastLoads(day(lift("squat", 5)), last)[0].exercises;
    expect(squat.weight).toBe(100);
  });

  it("leaves a lift not done before, a bodyweight lift and a timed one as the plan has them", () => {
    const plan = day(
      lift("romanian-deadlift", 8),
      lift("pull-ups", 8, { weight: 0, movementCategory: "vertical_pull" }),
      lift("plank", 30, { weight: 0, repUnit: "seconds" })
    );
    const last = new Map([
      ["pull-ups", [{ weightKg: 10, reps: 6 }]],
      ["plank", [{ weightKg: 0, reps: 45 }]],
    ]);
    expect(withLastLoads(plan, last)).toEqual(plan);
  });

  it("rounds to the lifter's own plates", () => {
    const last = new Map([["squat", [{ weightKg: 100, reps: 5 }]]]);
    const [squat] = withLastLoads(day(lift("squat", 10)), last, "lbs")[0]
      .exercises;
    expect(squat.weight).toBe(scaleLoadForReps(100, 5, 10, "lbs"));
  });
});

/* Owner, 29 November 2026: every first weight starts from the person's own
   saved sets where they have them, and from the profile only for a lift
   they have never done. A first plan built for an account with sessions
   started its bench at 60 kg after 82.5 kg × 6, 6, 6, 6 (61% of the e1RM),
   and Train's Add started an incline bench at 45 kg after 25 kg × 12. */
describe("addedLiftWeight (both Adds)", () => {
  const ctx = {
    bodyweightKg: 82,
    experience: "intermediate" as const,
    sex: "male",
  };

  it("starts from the last session, at the reps an added lift starts at", () => {
    const lastSets = new Map([
      [
        "incline-bench",
        [
          { weightKg: 25, reps: 12 },
          { weightKg: 25, reps: 12 },
        ],
      ],
    ]);
    // 12 reps last time and 10 now: the weight is kept, never raised.
    expect(
      addedLiftWeight("incline-bench", { lastSets, loadContext: ctx })
    ).toBe(25);
    expect(addedExerciseWeight("incline-bench", ctx)).toBeGreaterThan(25);
  });

  it("takes less for more reps than last time", () => {
    const lastSets = new Map([["bench-press", [{ weightKg: 82.5, reps: 6 }]]]);
    expect(addedLiftWeight("bench-press", { lastSets })).toBe(
      scaleLoadForReps(82.5, 6, ADDED_LIFT_REPS)
    );
  });

  it("is the profile's guess for a lift never done, and with no sets read", () => {
    const lastSets = new Map([["squat", [{ weightKg: 100, reps: 5 }]]]);
    expect(addedLiftWeight("bench-press", { lastSets, loadContext: ctx })).toBe(
      addedExerciseWeight("bench-press", ctx)
    );
    expect(addedLiftWeight("bench-press", { loadContext: ctx })).toBe(
      addedExerciseWeight("bench-press", ctx)
    );
  });

  it("leaves a bodyweight lift to its session", () => {
    const lastSets = new Map([["pull-ups", [{ weightKg: 10, reps: 8 }]]]);
    expect(addedLiftWeight("pull-ups", { lastSets })).toBe(0);
  });
});

describe("seedStartingLoads' fromSets (a plan built, reset or rebuilt)", () => {
  const ctx = {
    bodyweightKg: 82.1,
    experience: "intermediate" as const,
    sex: "male",
  };
  const lastSets = new Map([["bench-press", [{ weightKg: 82.5, reps: 6 }]]]);
  const fromSets = (ex: ProgramExercise, reps: number) =>
    lastLoadFor(ex, reps, lastSets);

  it("starts a lift with no history of its own from the person's sets", () => {
    const [seeded] = seedStartingLoads(
      day(lift("bench-press", 6, { weight: 0 })),
      ctx,
      6,
      { fromSets }
    );
    expect(seeded.exercises[0].weight).toBe(82.5);
    expect(seeded.exercises[0].lastSuccessfulWeight).toBe(82.5);
  });

  it("gives a lift never done the profile's guess, as before", () => {
    const [withSets] = seedStartingLoads(
      day(lift("squat", 6, { weight: 0 })),
      ctx,
      6,
      { fromSets }
    );
    const [without] = seedStartingLoads(
      day(lift("squat", 6, { weight: 0 })),
      ctx,
      6
    );
    expect(withSets.exercises[0].weight).toBe(without.exercises[0].weight);
  });

  it("reads a lift on two days at its higher-rep day's reps, so neither day starts above the person's sets", () => {
    /* A bench on a 6-10 day and an 8-12 day, last done at 82.5 kg × 6:
       his sets give 78.2 kg at 8 reps. Read at the programme's anchor
       (6), both days took 82.5, the 8-12 day above his own e1RM's weight
       for its reps (owner review, 29 November 2026). */
    const week = [
      {
        dayName: "Full Body A",
        exercises: [lift("bench-press", 6, { weight: 0 })],
      },
      {
        dayName: "Full Body C",
        exercises: [lift("bench-press", 8, { weight: 0 })],
      },
    ] as unknown as WorkoutDay[];
    const seeded = seedStartingLoads(week, ctx, 6, { fromSets });
    const eightRepWeight = scaleLoadForReps(82.5, 6, 8);
    expect(eightRepWeight).toBe(77.5);
    for (const day of seeded)
      expect(day.exercises[0].weight).toBe(eightRepWeight);
  });

  it("keeps a lift the plan has history for", () => {
    const [kept] = seedStartingLoads(
      day(
        lift("bench-press", 6, {
          weight: 70,
          performanceHistory: [
            {
              date: "2026-11-01",
              weight: 70,
              repsCompleted: 6,
              setsCompleted: 3,
            },
          ] as unknown as ProgramExercise["performanceHistory"],
        })
      ),
      ctx,
      6,
      { fromSets }
    );
    expect(kept.exercises[0].weight).toBe(70);
  });
});

describe("a first plan built for an account with sessions (owner, 29 Nov 2026)", () => {
  const ctx = {
    bodyweightKg: 82.1,
    experience: "intermediate" as const,
    sex: "male",
  };
  const lastSets = new Map([
    ["bench-press", [6, 6, 6, 6].map((reps) => ({ weightKg: 82.5, reps }))],
    ["squat", [5, 5, 5, 4].map((reps) => ({ weightKg: 105, reps }))],
  ]);
  const build = (withSets: boolean) =>
    generateProgram(
      3,
      undefined,
      "hypertrophy",
      ctx,
      undefined,
      "intermediate",
      60,
      undefined,
      false,
      undefined,
      withSets ? (ex, reps) => lastLoadFor(ex, reps, lastSets) : undefined
    ).workouts.flatMap((d) => d.exercises);
  const weightOf = (lifts: ProgramExercise[], id: string) =>
    lifts.find((ex) => ex.exerciseId === id)?.weight;

  it("starts the bench and the squat from the person's sets, not the profile's guess", () => {
    const before = build(false);
    const after = build(true);
    // The seeded account in the capture harness: 60 kg and 90 kg before.
    expect(weightOf(before, "bench-press")).toBeLessThan(70);
    // At the highest reps the week asks of the bench, never over its sets.
    const benchReps = Math.max(
      ...after
        .filter((e) => e.exerciseId === "bench-press")
        .map((e) => e.baseReps ?? e.reps)
    );
    expect(weightOf(after, "bench-press")).toBe(
      scaleLoadForReps(82.5, 6, benchReps)
    );
    expect(weightOf(after, "bench-press")).toBeGreaterThan(70);
    const squatReps = Math.max(
      ...after
        .filter((e) => e.exerciseId === "squat")
        .map((e) => e.baseReps ?? e.reps)
    );
    expect(weightOf(after, "squat")).toBe(scaleLoadForReps(105, 4, squatReps));
    expect(weightOf(after, "squat")).toBeGreaterThan(
      weightOf(before, "squat") ?? 0
    );
  });

  it("changes nothing for a lift with no sets", () => {
    const before = build(false);
    const after = build(true);
    for (const ex of after.filter(
      (e) => e.exerciseId !== "bench-press" && e.exerciseId !== "squat"
    ))
      expect(ex.weight).toBe(weightOf(before, ex.exerciseId));
  });
});

describe("a lift built again in the weeks after a marathon", () => {
  const climb = {
    exerciseId: "squat",
    from: 100,
    unit: "kg",
    target: 5,
    shown: true,
    rested: "race",
  } as const;

  it("reads the plan's weight behind a lighter one, with no session on it yet", () => {
    // Lift days changed twice: the slot the first change built has no
    // sessions, and the second read the half-weight one just done.
    expect(
      planLoadFor(
        lift("squat", 5),
        5,
        day(lift("squat", 5, { weight: 50, preDeloadWeight: 100 }))
      )
    ).toBe(100);
    expect(
      planLoadFor(
        lift("squat", 5),
        5,
        day(lift("squat", 5, { weight: 90, lowered: climb }))
      )
    ).toBe(90);
    // A lift neither lifted nor made lighter is still a first guess.
    expect(planLoadFor(lift("squat", 5), 5, day(lift("squat", 5)))).toBeNull();
  });

  it("climbs back to where it was, never past it", () => {
    const old = day(lift("squat", 5, { weight: 90, lowered: climb }));
    const built = (weight: number) =>
      withPlanClimb(lift("squat", 5, { weight }), old, false, "kg").lowered
        ?.from;
    expect(built(90)).toBe(100);
    // In the slot of a session already lifted heavier.
    expect(built(95)).toBe(100);
  });
});
