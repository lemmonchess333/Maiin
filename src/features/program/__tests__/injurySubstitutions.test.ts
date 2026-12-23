/**
 * Tests for `findSafeSubstitute` — the PT-curated injury-aware
 * exercise swap helper used by `applyInjuryFilters` to replace
 * contraindicated exercises with safe alternatives.
 *
 * What we pin:
 *   1. Multi-injury intersection — a substitute must clear EVERY
 *      injury the user has, not just one. This is the W1a fix:
 *      pre-W1a a knee+lower_back user could be swapped from
 *      Barbell Squat → Leg Press (clears knee, fails lower_back),
 *      silently. The `safeFor.includes(injury)` AND ensures every
 *      relevant injury is cleared.
 *   2. excludeIds — prevents two contraindicated exercises on the
 *      same day from both swapping to the same safe candidate
 *      (the "two Bulgarian Split Squats in a row" trap).
 *   3. Unknown exercise / no candidates → null, so the caller's
 *      "keep with warning note" path fires rather than swallowing
 *      the failure silently.
 *   4. Injury-category filtering — strings outside the
 *      InjuryCategory union (e.g. "ankle", "neck") are dropped
 *      from the relevance check so they don't accidentally
 *      block a swap.
 *   5. A preference below equipment — the injury filter's way of
 *      keeping a lift to two days a week. It reorders, never
 *      excludes, and a lift the person's kit has comes first.
 */
import { describe, it, expect } from "vitest";
import { getExerciseById } from "@/lib/exercises";
import { buildPlan } from "../planBuilder";
import {
  normalizeProgramState,
  type Experience,
  type ProgramState,
} from "../programTypes";
import {
  CONTRAINDICATED,
  INJURY_SUBSTITUTIONS,
  contraindicatedFor,
  findSafeSubstitute,
  suitsLevel,
} from "../injurySubstitutions";

describe("findSafeSubstitute — happy path", () => {
  it("returns the first safe substitute for a single injury", () => {
    /* Deadlift has multiple substitutes; the first ordered candidate
       is trap-bar-deadlift which is safeFor lower_back. */
    const result = findSafeSubstitute("deadlift", ["lower_back"]);
    expect(result?.id).toBe("trap-bar-deadlift");
    expect(result?.safeFor).toContain("lower_back");
  });

  it("returns a substitute that clears MULTIPLE injuries when the user has more than one", () => {
    /* knee + lower_back together: deadlift's first candidate
       trap-bar-deadlift is only safeFor lower_back (not knee),
       so the iteration must continue. The next ordered candidate
       with both is hip-thrust (safeFor: lower_back + knee). */
    const result = findSafeSubstitute("deadlift", ["lower_back", "knee"]);
    expect(result?.id).toBe("hip-thrust");
    expect(result?.safeFor).toContain("lower_back");
    expect(result?.safeFor).toContain("knee");
  });

  it("returns null when no candidate clears all the user's injuries", () => {
    /* A made-up combination that no real candidate handles —
       force-feeding the table an injury combination no entry
       covers. The "wrist + elbow" combo on a "deadlift" entry
       can't be cleared because none of the deadlift candidates
       are safeFor wrist or elbow. */
    const result = findSafeSubstitute("deadlift", ["wrist", "elbow"]);
    expect(result).toBeNull();
  });
});

describe("findSafeSubstitute — excludeIds", () => {
  it("skips a candidate whose id is in excludeIds", () => {
    /* If the same day already has trap-bar-deadlift on it (e.g. a
       previous swap already landed there), the next swap from a
       different lower_back contra exercise should skip it and
       fall to the next ordered candidate. */
    const excluded = new Set(["trap-bar-deadlift"]);
    const result = findSafeSubstitute("deadlift", ["lower_back"], excluded);
    expect(result?.id).not.toBe("trap-bar-deadlift");
    /* Next candidate in deadlift's list is the hip thrust: the rack pull
       left the list (training deep dive, D2). */
    expect(result?.id).toBe("hip-thrust");
  });

  it("returns null when ALL safe candidates are excluded", () => {
    /* Exclude every deadlift substitute that clears lower_back —
       caller's job to surface the no-safe-swap path. */
    const excluded = new Set([
      "trap-bar-deadlift",
      "rack-pull",
      "hip-thrust",
      "glute-ham-raise",
      "glute-bridge",
    ]);
    const result = findSafeSubstitute("deadlift", ["lower_back"], excluded);
    expect(result).toBeNull();
  });
});

describe("findSafeSubstitute — guards", () => {
  it("returns null for an exercise id with no entry in the table", () => {
    const result = findSafeSubstitute("not-a-real-exercise-id", ["lower_back"]);
    expect(result).toBeNull();
  });

  it("returns null when the user has no contraindicated injuries", () => {
    /* No injuries → no swap needed; the relevance filter empties
       the list and the function early-returns null. */
    expect(findSafeSubstitute("deadlift", [])).toBeNull();
  });

  it("filters out unknown injury strings before matching", () => {
    /* "ankle" isn't in InjuryCategory — the function drops it.
       If only unknown strings are passed, we should get null,
       not a false-positive match against an empty safeFor set. */
    expect(findSafeSubstitute("deadlift", ["ankle", "neck"])).toBeNull();
  });

  it("matches successfully when the user has a mix of known + unknown injuries", () => {
    /* "ankle" is dropped; lower_back remains; the swap proceeds
       normally rather than failing because of the noise input. */
    const result = findSafeSubstitute("deadlift", ["ankle", "lower_back"]);
    expect(result?.id).toBe("trap-bar-deadlift");
  });
});

describe("findSafeSubstitute — a preference below equipment (the week's cap)", () => {
  const homeGym = (id: string) =>
    ["Dumbbells", "Bodyweight", "Kettlebell"].includes(
      getExerciseById(id)?.equipment ?? ""
    );

  it("takes the first safe substitute the preference accepts", () => {
    /* The injury filter prefers a lift the week has fewer than twice:
       with the trap bar deadlift on two days already, the hip thrust. */
    const result = findSafeSubstitute(
      "deadlift",
      ["lower_back"],
      undefined,
      undefined,
      (id) => id !== "trap-bar-deadlift"
    );
    expect(result?.id).toBe("hip-thrust");
  });

  it("ranks below equipment: a lift the person can do beats one under the cap", () => {
    /* At home the glute bridge is the only deadlift substitute the kit
       has; refused by the preference, it is still the one. */
    const result = findSafeSubstitute(
      "deadlift",
      ["lower_back"],
      undefined,
      homeGym,
      (id) => id !== "glute-bridge"
    );
    expect(result?.id).toBe("glute-bridge");
  });

  it("is never a filter: accepting none, it gives the first", () => {
    const result = findSafeSubstitute(
      "deadlift",
      ["lower_back"],
      undefined,
      undefined,
      () => false
    );
    expect(result?.id).toBe("trap-bar-deadlift");
  });
});

describe("findSafeSubstitute, a level between equipment and the week's cap (H1)", () => {
  it("gives a beginner the squat to a bench and a lifter past that the split squat", () => {
    const forLevel = (experience: Experience) =>
      findSafeSubstitute(
        "squat",
        ["knee"],
        undefined,
        undefined,
        undefined,
        (id) => suitsLevel(id, experience)
      )?.id;
    expect(forLevel("beginner")).toBe("goblet-box-squat");
    expect(forLevel("intermediate")).toBe("bulgarian-split");
    expect(forLevel("advanced")).toBe("bulgarian-split");
  });

  it("is never a filter: a safe lift above the level beats none", () => {
    expect(
      findSafeSubstitute(
        "squat",
        ["knee"],
        undefined,
        undefined,
        undefined,
        () => false
      )?.id
    ).toBe("bulgarian-split");
  });
});

describe("findSafeSubstitute — deterministic ordering", () => {
  it("always returns the first matching candidate (not a random one)", () => {
    /* Called twice with the same inputs, must return the same
       substitute. Pins that the iteration is in-order and not
       randomised — `applyInjuryFilters` relies on this so a
       second swap with the same inputs lands the same place. */
    const a = findSafeSubstitute("barbell-row", ["lower_back"]);
    const b = findSafeSubstitute("barbell-row", ["lower_back"]);
    expect(a?.id).toBe(b?.id);
    expect(a?.id).toBe("chest-supported-db-row");
  });
});

describe("CONTRAINDICATED — the lifts each injury's promise names (Lift4 (11))", () => {
  it("gives every named lift a substitute for each injury it is named for", () => {
    const missing: string[] = [];
    for (const [id, injuries] of Object.entries(CONTRAINDICATED)) {
      for (const injury of injuries) {
        if (!findSafeSubstitute(id, [injury]))
          missing.push(`${id} / ${injury}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("never offers a substitute for an injury it is itself named for", () => {
    // Or the next save would swap it again: the old table offered the seated
    // dumbbell press for a shoulder its own entry flagged.
    const loops: string[] = [];
    for (const [id, candidates] of Object.entries(INJURY_SUBSTITUTIONS)) {
      for (const c of candidates) {
        for (const injury of contraindicatedFor(c.id, c.safeFor)) {
          loops.push(`${id} → ${c.id} (${injury})`);
        }
      }
    }
    expect(loops).toEqual([]);
  });

  it("offers a sore lower back no rack pull and no kettlebell swing", () => {
    // Training deep dive, D2: the rack pull is the deadlift from the knee at
    // more weight, and the swing a fast hinge at up to the deadlift's.
    const offered = Object.entries(INJURY_SUBSTITUTIONS).flatMap(
      ([id, candidates]) =>
        candidates
          .filter((c) => c.safeFor.includes("lower_back"))
          .filter((c) => c.id === "rack-pull" || c.id === "kettlebell-swing")
          .map((c) => `${id} → ${c.id}`)
    );
    expect(offered).toEqual([]);
  });

  it("rules out loaded trunk flexion for a sore lower back", () => {
    for (const id of [
      "crunches",
      "cable-crunch",
      "decline-sit-up",
      "leg-raise",
    ]) {
      expect(contraindicatedFor(id, ["lower_back"])).toEqual(["lower_back"]);
      expect(findSafeSubstitute(id, ["lower_back"])?.id).toMatch(
        /^(dead-bug|pallof-press|plank|side-plank)$/
      );
    }
  });

  it("reads only the injuries asked about", () => {
    expect(contraindicatedFor("squat", ["knee", "shoulder"])).toEqual(["knee"]);
    expect(contraindicatedFor("squat", ["none"])).toEqual([]);
    expect(contraindicatedFor("lateral-raise", ["shoulder"])).toEqual([]);
  });
});

/* S5 (engine audit, 30 November 2026): the swap wrote the table's own copy
   of a substitute's name, which had drifted from the catalogue on seven
   lifts ("Seated DB Press" for the Dumbbell Shoulder Press), and records
   are kept by name. Every lift a plan holds is named as the catalogue
   names it. */
describe("a plan built around an injury", () => {
  it("names every lift as the catalogue does", () => {
    const off: string[] = [];
    for (const injuries of [
      ["lower_back"],
      ["knee"],
      ["shoulder"],
      ["wrist"],
      ["elbow"],
      ["lower_back", "shoulder", "wrist"],
    ])
      for (const equipment of ["full_gym", "home_gym", "minimal"] as const)
        for (const liftDays of [2, 3, 4, 5]) {
          const { programState } = buildPlan({
            primaryGoal: "strength",
            nutritionPhase: "recomp",
            experience: "beginner",
            liftDays,
            preferredSplit: "auto",
            runMode: "freeform",
            weeklyRunDays: 0,
            equipment,
            injuries,
            sessionMinutes: 60,
            bodyweightKg: 80,
            sex: "male",
            currentDate: "2026-05-14",
          });
          for (const day of programState.workouts)
            for (const ex of day.exercises) {
              const catalogue = getExerciseById(ex.exerciseId)?.name;
              if (catalogue && catalogue !== ex.name)
                off.push(`${ex.exerciseId}: ${ex.name}`);
            }
        }
    expect([...new Set(off)]).toEqual([]);
  });

  it("reads a stored plan's old name as the catalogue's", () => {
    const state = normalizeProgramState({
      workouts: [
        {
          dayName: "Upper",
          completed: false,
          exercises: [
            {
              exerciseId: "db-shoulder-press",
              name: "Seated DB Press",
              sets: 3,
              reps: 10,
              weight: 12.5,
            },
          ],
        },
      ],
    } as unknown as ProgramState);
    expect(state.workouts[0].exercises[0].name).toBe("Dumbbell Shoulder Press");
  });
});
