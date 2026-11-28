import { describe, it, expect } from "vitest";
import {
  daysPerMuscle,
  DIRECT_ONCE_MUSCLES,
  frequencyAdditions,
} from "../weeklyFrequency";
import type { ProgramExercise, WorkoutDay } from "../programTypes";

function ex(
  exerciseId: string,
  movementCategory: ProgramExercise["movementCategory"],
  over: Partial<ProgramExercise> = {}
): ProgramExercise {
  return {
    name: exerciseId,
    exerciseId,
    instanceId: exerciseId,
    movementCategory,
    sets: 3,
    reps: 8,
    weight: 40,
    progressionType: "double",
    lastSuccessfulWeight: 40,
    lastAttemptedWeight: 40,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...over,
  };
}

const day = (
  dayName: string,
  dayType: string,
  exercises: ProgramExercise[]
): WorkoutDay => ({ dayName, dayType, completed: false, exercises });

/** Squat, bench, row and a hinge: every big muscle, and nothing for the
 *  side delts, calves or abs. */
const fullBody = (name: string) =>
  day(name, "full_body", [
    ex("squat", "knee_dominant"),
    ex("bench-press", "horizontal_push"),
    ex("barbell-row", "horizontal_pull", { isAccessory: true }),
    ex("romanian-deadlift", "hip_dominant", { isAccessory: true }),
  ]);

const upper = (name: string, extra: ProgramExercise[] = []) =>
  day(name, "upper", [
    ex("bench-press", "horizontal_push"),
    ex("barbell-row", "horizontal_pull"),
    ...extra,
  ]);
const lower = (name: string, extra: ProgramExercise[] = []) =>
  day(name, "lower", [
    ex("squat", "knee_dominant"),
    ex("romanian-deadlift", "hip_dominant", { isAccessory: true }),
    ...extra,
  ]);

const lateral = () =>
  ex("lateral-raise", "vertical_push", { isAccessory: true });
const seatedCalf = () =>
  ex("seated-calf-raise", "knee_dominant", { isAccessory: true });
const crunch = () => ex("cable-crunch", "core", { isAccessory: true });

describe("daysPerMuscle — the days a week each muscle is worked on", () => {
  it("counts a muscle a lift works as a secondary, as the volume model does", () => {
    const days = daysPerMuscle([fullBody("A")]);
    // A row's sets count toward the biceps; nothing here reaches the calves.
    expect(days.get("Biceps")).toBe(1);
    expect(days.get("Quads")).toBe(1);
    expect(days.has("Calves")).toBe(false);
  });
});

const curl = () => ex("db-curl", "elbow_flexion", { isAccessory: true });
const pushdown = () =>
  ex("rope-tricep-pushdown", "elbow_extension", { isAccessory: true });

describe("frequencyAdditions — big muscles twice, small ones once (Eng1 call 5)", () => {
  it("names the small muscles as the call does: calves, side delts, abs and arms", () => {
    expect([...DIRECT_ONCE_MUSCLES].sort()).toEqual(
      ["Abs", "Biceps", "Calves", "SideDelts", "Triceps"].sort()
    );
  });

  it("gives a one-day plan the small muscles' lifts, and no second day", () => {
    const added = frequencyAdditions([fullBody("A")]);
    expect(added.map((a) => a.exerciseId).sort()).toEqual(
      [
        "cable-crunch",
        "db-curl",
        "lateral-raise",
        "rope-tricep-pushdown",
        "standing-calf-raise",
      ].sort()
    );
  });

  it("gives each small muscle one lift of its own, never a second day", () => {
    /* Until 28 November 2026 the side delts, calves and abs got a lift on
       each of two days; a row's biceps and a press's triceps counted as
       their two days, so the arms got none of their own. */
    const added = frequencyAdditions([fullBody("A"), fullBody("B")]);
    for (const id of [
      "lateral-raise",
      "standing-calf-raise",
      "cable-crunch",
      "db-curl",
      "rope-tricep-pushdown",
    ]) {
      expect(
        added.filter((a) => a.exerciseId === id),
        id
      ).toHaveLength(1);
    }
    // The big muscles are worked on both days already.
    expect(added).toHaveLength(5);
  });

  it("counts only a lift of the muscle's own as its direct work", () => {
    // A row works the biceps and a press the triceps, on both days: that
    // is not direct work, so each arm still gets a lift once.
    const days = [fullBody("A"), fullBody("B")];
    expect(daysPerMuscle(days).get("Biceps")).toBe(2);
    expect(frequencyAdditions(days)).toContainEqual(
      expect.objectContaining({ exerciseId: "db-curl" })
    );
    // With a curl and a pushdown in the week, nothing more for the arms.
    const armed = frequencyAdditions([
      fullBody("A"),
      day("B", "full_body", [...fullBody("B").exercises, curl(), pushdown()]),
    ]);
    expect(armed.some((a) => a.exerciseId === "db-curl")).toBe(false);
    expect(armed.some((a) => a.exerciseId === "rope-tricep-pushdown")).toBe(
      false
    );
  });

  it("puts a small muscle's lift on a day of its kind, then the lightest", () => {
    const added = frequencyAdditions([
      upper("Upper A", [lateral()]),
      lower("Lower A", [seatedCalf(), crunch()]),
      upper("Upper B", [
        ex("lat-pulldown", "vertical_pull", { isAccessory: true }),
      ]),
      lower("Lower B"),
    ]);
    // Side delts, calves and abs have their lift already: no second day.
    for (const id of ["lateral-raise", "seated-calf-raise", "cable-crunch"]) {
      expect(
        added.some((a) => a.exerciseId === id),
        id
      ).toBe(false);
    }
    // The arms go on an upper day, the lighter one first.
    const arms = added.filter((a) =>
      ["db-curl", "rope-tricep-pushdown"].includes(a.exerciseId)
    );
    expect(arms).toHaveLength(2);
    for (const a of arms) expect([0, 2]).toContain(a.day);
  });

  it("still gives a big muscle short of two days its second day", () => {
    // Two upper days and nothing for the legs: the legs' big muscles end
    // on both days, on days of any kind as there is no lower one.
    const days = [upper("Upper A"), upper("Upper B")];
    const added = frequencyAdditions(days);
    const after = days.map((d, i) => ({
      exercises: [
        ...d.exercises,
        ...added
          .filter((a) => a.day === i)
          .map((a) => ex(a.exerciseId, "knee_dominant", { isAccessory: true })),
      ],
    }));
    const counts = daysPerMuscle(after);
    for (const muscle of ["Quads", "Hamstrings", "Glutes"] as const) {
      expect(counts.get(muscle) ?? 0, muscle).toBe(2);
    }
  });

  it("leaves a muscle with its lift already alone", () => {
    const added = frequencyAdditions([
      upper("Upper A", [lateral()]),
      upper("Upper B"),
    ]);
    expect(added.some((a) => a.exerciseId === "lateral-raise")).toBe(false);
  });
});
