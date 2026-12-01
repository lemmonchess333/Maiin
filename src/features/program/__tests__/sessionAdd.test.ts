/**
 * An exercise added in a session (Mob1 call 1) takes the numbers Train's
 * Add gives an added lift (Lift5 (b)), starts from the weight it was last
 * lifted at, and never reaches the plan.
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { addedLiftReps, addedRow, exerciseAddedToday } from "../sessionAdd";
import { roleRepsFor } from "../roleTable";
import { addedExerciseWeight } from "../startingLoads";
import {
  ADDED_LIFT_REPS,
  addedLiftWeight,
  addedLiftWeightFromSets,
} from "../carriedLoads";
import { scaleLoadForReps, withRoleNumbers } from "../represcribe";
import { applySessionProgression } from "../sessionCompletion";
import {
  normalizeExercise,
  type ProgramState,
  type ProgramExercise,
} from "../programTypes";

/* Engine audit, 30 November 2026, S4: last time's weight was read at the
   10 reps an added lift starts at, then moved to the role's reps by a move
   that never adds load, so a squat last done 100 kg × 5 came back at
   87.5 kg × 5. Both Adds now read it at the role's reps. */
describe("an added lift at the reps it was last done at (S4)", () => {
  const ROLE_CASES = [
    ["squat", 100, "strength", "beginner"],
    ["bench-press", 70, "strength", "intermediate"],
    ["deadlift", 140, "general", "beginner"],
    ["lat-pulldown", 55, "strength", "advanced"],
    ["cable-fly", 20, "hypertrophy", "intermediate"],
  ] as const;
  const lastAt = (id: string, weightKg: number, reps: number) =>
    new Map([[id, [1, 2, 3].map(() => ({ weightKg, reps }))]]);

  it("starts in a session at that weight", () => {
    for (const [id, kg, goal, experience] of ROLE_CASES) {
      const reps = addedLiftReps(
        id,
        [{ dayName: "", dayType: "lift", exercises: [], completed: false }],
        0,
        goal,
        experience
      );
      const today = exerciseAddedToday(id, {
        instanceId: "x",
        goal,
        experience,
        lastSets: lastAt(id, kg, reps),
      });
      expect(today.reps, id).toBe(reps);
      expect(today.weight, `${id} × ${reps}`).toBe(kg);
    }
  });

  it("is held there by the reducer's role move on Train", () => {
    const server = createRequire(import.meta.url)(
      "../../../../functions/lib/represcribe"
    ) as { withRoleNumbers: typeof withRoleNumbers };
    for (const [id, kg, goal, experience] of ROLE_CASES) {
      const week = [
        { dayName: "Upper", dayType: "upper", exercises: [], completed: false },
      ];
      const reps = addedLiftReps(id, week, 0, goal, experience);
      const weight = addedLiftWeight(id, {
        lastSets: lastAt(id, kg, reps),
        reps,
      });
      const sent = [
        { ...week[0], exercises: [addedRow(id, "cmd-1-0", weight)] },
      ];
      for (const roleMove of [withRoleNumbers, server.withRoleNumbers]) {
        const stored = roleMove(sent, 0, "cmd-1-0", goal, experience)[0]
          .exercises[0];
        expect(stored.reps, id).toBe(reps);
        expect(stored.weight, `${id} × ${reps}`).toBe(kg);
      }
    }
  });

  it("starts there when last time is read after it was added", () => {
    for (const [id, kg, goal, experience] of ROLE_CASES) {
      const added = exerciseAddedToday(id, {
        instanceId: "x",
        goal,
        experience,
      });
      expect(
        addedLiftWeightFromSets(added, lastAt(id, kg, added.reps)),
        `${id} × ${added.reps}`
      ).toBe(kg);
    }
  });
});

describe("exerciseAddedToday", () => {
  it("an isolation takes an isolation's numbers, not a 3 × 10", () => {
    const raise = exerciseAddedToday("lateral-raise", {
      instanceId: "today-1",
      goal: "hypertrophy",
      experience: "intermediate",
    });
    const role = roleRepsFor(
      "hypertrophy",
      { exerciseId: "lateral-raise" },
      "intermediate"
    );
    expect(raise).toMatchObject({
      exerciseId: "lateral-raise",
      name: "Lateral Raise",
      instanceId: "today-1",
      sets: role.sets,
      reps: role.bottom,
    });
    expect(raise.reps).toBeGreaterThanOrEqual(12);
  });

  it("a compound takes a main lift's numbers", () => {
    const squat = exerciseAddedToday("squat", {
      instanceId: "today-2",
      goal: "strength",
      experience: "intermediate",
    });
    const role = roleRepsFor(
      "strength",
      { exerciseId: "squat" },
      "intermediate"
    );
    expect(squat.sets).toBe(role.sets);
    expect(squat.reps).toBe(role.bottom);
  });

  it("starts from its last session, as Train's Add does (owner, 29 Nov 2026)", () => {
    const lastSets = new Map([
      [
        "db-curl",
        [
          { weightKg: 14, reps: 10 },
          { weightKg: 14, reps: 10 },
        ],
      ],
    ]);
    const curl = exerciseAddedToday("db-curl", {
      instanceId: "today-3",
      goal: "hypertrophy",
      experience: "beginner",
      lastSets,
    });
    // The rule both Adds share, then the role's numbers.
    expect(addedLiftWeight("db-curl", { lastSets })).toBe(14);
    expect(curl.weight).toBe(
      scaleLoadForReps(14, ADDED_LIFT_REPS, curl.baseReps ?? curl.reps)
    );
    expect(curl.weight).toBeGreaterThan(0);
    expect(curl.weight).toBeLessThanOrEqual(14);
  });

  it("with no history, starts from Train's first guess for an added lift", () => {
    const ctx = { bodyweightKg: 80, experience: "beginner" as const };
    const bench = exerciseAddedToday("bench-press", {
      instanceId: "today-4",
      goal: "general",
      experience: "beginner",
      loadContext: ctx,
    });
    expect(bench.weight).toBeGreaterThan(0);
    expect(bench.weight).toBeLessThanOrEqual(
      addedExerciseWeight("bench-press", ctx)
    );
  });

  it("a hold is counted in seconds", () => {
    const plank = exerciseAddedToday("plank", {
      instanceId: "today-5",
      goal: "general",
      experience: "beginner",
    });
    expect(plank.repUnit).toBe("seconds");
    expect(plank.reps).toBe(30);
  });

  it("its sets move nothing in the plan", () => {
    const planned: ProgramExercise = normalizeExercise({
      name: "Bench Press",
      exerciseId: "bench-press",
      instanceId: "plan-bench",
      sets: 3,
      reps: 8,
      weight: 60,
    });
    const added = exerciseAddedToday("lateral-raise", {
      instanceId: "today-6",
      goal: "hypertrophy",
      experience: "beginner",
    });
    const state = {
      workouts: [
        {
          dayName: "Push",
          dayType: "push",
          exercises: [planned],
          completed: false,
        },
      ],
      settings: { autoProgression: true },
    } as unknown as ProgramState;
    const after = applySessionProgression(state, 0, {
      completionId: "c1",
      date: "2026-10-20",
      prescription: {
        dayName: "Push",
        exercises: [planned, added],
        progressionBaseline: [planned],
      },
      // The plan's lift not done; the added one done in full.
      setLogs: [
        [],
        Array.from({ length: added.sets }, () => ({
          weight: 8,
          reps: 20,
          completed: true,
        })),
      ],
    });
    expect(after.workouts[0].exercises).toHaveLength(1);
    expect(after.workouts[0].exercises[0]).toEqual(planned);
  });
});
