import { describe, it, expect } from "vitest";
import type { SavedProgrammeCompletion } from "@/lib/workoutCompletion";
import { lastSetsByExercise } from "../lastSets";
import { startingSetRows } from "../setStartValues";

/** Rows as a new session builds them: a warm-up, then the plan's sets. */
function rows(weight: number, reps: number, working = 3, warmups = 0) {
  return [
    ...Array.from({ length: warmups }, () => ({
      type: "warmup",
      weight: 20,
      reps: 10,
    })),
    ...Array.from({ length: working }, () => ({
      type: "working",
      weight,
      reps,
    })),
  ];
}

/** A saved session's sets of one lift, as the next session reads them. */
function lastSets(
  sets: readonly (readonly [weight: number, reps: number])[],
  asked: { weight: number; reps: number; baseReps?: number }
) {
  const session = {
    exercises: [
      {
        exerciseId: "squat",
        exerciseName: "Barbell Squat",
        category: "Legs",
        caloriesBurned: 0,
        sets: sets.map(([weightKg, reps], i) => ({
          setNumber: i + 1,
          weightKg,
          reps,
          type: "working" as const,
        })),
      },
    ],
    programmeCompletion: {
      context: {
        progression: {
          prescription: { exercises: [{ exerciseId: "squat", ...asked }] },
        },
      },
    } as unknown as SavedProgrammeCompletion,
  };
  return lastSetsByExercise([session])
    .get("squat")
    ?.map(({ weightKg, ...set }) => ({ ...set, weight: weightKg }));
}

const values = (out: { weight: number; reps: number }[]) =>
  out.map((row) => `${row.weight}x${row.reps}`);

describe("startingSetRows — each set starts from what it did last time (Lift4)", () => {
  it("starts the sets at the weight followed from the plan, where its step lands", () => {
    const out = startingSetRows(rows(62.5, 8), { weight: 62.5, reps: 8 }, [
      { weight: 60, reps: 12 },
      { weight: 60, reps: 12 },
      { weight: 60, reps: 12 },
    ]);
    expect(values(out)).toEqual(["62.5x8", "62.5x8", "62.5x8"]);
  });

  it("keeps a top set as lifted", () => {
    const out = startingSetRows(rows(92.5, 5), { weight: 92.5, reps: 5 }, [
      { weight: 100, reps: 3 },
      { weight: 90, reps: 5 },
      { weight: 90, reps: 5 },
    ]);
    expect(values(out)).toEqual(["100x3", "92.5x5", "92.5x5"]);
  });

  /* Training build list, H4: 60 x 5 asked, 60 x 2 done, then 40 x 5 twice.
     The plan follows the 40, and the 60 x 2 came back in sessions 2 to 9. */
  it("starts a set that came up short from the plan, and stays there", () => {
    let last = lastSets(
      [
        [60, 2],
        [40, 5],
        [40, 5],
      ],
      { weight: 60, reps: 5 }
    );
    for (const weight of [42.5, 45, 47.5, 50, 52.5, 55, 57.5, 60]) {
      const out = startingSetRows(rows(weight, 5), { weight, reps: 5 }, last);
      expect(values(out), String(weight)).toEqual(
        Array(3).fill(`${String(weight)}x5`)
      );
      last = lastSets(
        out.map((row) => [row.weight, row.reps] as const),
        { weight, reps: 5 }
      );
    }
  });

  it("keeps a top set heavier than its session asked for, however few reps", () => {
    const last = lastSets(
      [
        [100, 3],
        [90, 5],
        [90, 5],
      ],
      { weight: 90, reps: 5 }
    );
    const out = startingSetRows(rows(92.5, 5), { weight: 92.5, reps: 5 }, last);
    expect(values(out)).toEqual(["100x3", "92.5x5", "92.5x5"]);
  });

  it("keeps a heavier set that made the range's bottom", () => {
    // Asked 60 x 11, climbed from 8: 9 at 60 is inside the range.
    const last = lastSets(
      [
        [60, 9],
        [50, 11],
        [50, 11],
      ],
      { weight: 60, reps: 11, baseReps: 8 }
    );
    const out = startingSetRows(rows(52.5, 8), { weight: 52.5, reps: 8 }, last);
    expect(values(out)).toEqual(["60x9", "52.5x8", "52.5x8"]);
  });

  /* Engine audit, 30 November 2026 (S1): a heavier set last time started
     again in every session the plan made lighter on purpose, after a
     warm-up built for the lighter weight. */
  it("starts no row heavier than a plan that came down from last time", () => {
    const last = [
      { weight: 102.5, reps: 5 },
      { weight: 92.5, reps: 5 },
      { weight: 92.5, reps: 5 },
      { weight: 92.5, reps: 5 },
    ];
    // Eased back 20%, two misses lowered, race week, Easier today.
    for (const weight of [75, 82.5, 47.5, 80]) {
      const out = startingSetRows(
        rows(weight, 5, 4),
        { weight, reps: 5 },
        last
      );
      expect(values(out), `plan ${String(weight)}`).toEqual(
        Array(4).fill(`${String(weight)}x5`)
      );
    }
    // Two misses at 65 lowered the press to 57.5: last time's 60 back-off
    // starts at 57.5 too, and its lighter set as lifted.
    const lowered = startingSetRows(
      rows(57.5, 5, 4),
      { weight: 57.5, reps: 5 },
      [
        { weight: 65, reps: 5 },
        { weight: 60, reps: 5 },
        { weight: 52.5, reps: 5 },
        { weight: 65, reps: 1 },
      ]
    );
    expect(values(lowered)).toEqual(["57.5x5", "57.5x5", "52.5x5", "57.5x5"]);
  });

  it("keeps a lighter last set as lifted", () => {
    const out = startingSetRows(rows(60, 11), { weight: 60, reps: 11 }, [
      { weight: 60, reps: 10 },
      { weight: 60, reps: 10 },
      { weight: 50, reps: 10 },
    ]);
    expect(values(out)).toEqual(["60x11", "60x11", "50x10"]);
  });

  it("leaves warm-ups on their ramp and pairs sets past them", () => {
    const out = startingSetRows(rows(60, 8, 3, 2), { weight: 60, reps: 8 }, [
      { weight: 60, reps: 8 },
      { weight: 60, reps: 8 },
      { weight: 50, reps: 8 },
    ]);
    expect(values(out)).toEqual(["20x10", "20x10", "60x8", "60x8", "50x8"]);
  });

  it("starts a set with none last time from the plan", () => {
    const out = startingSetRows(rows(60, 8, 4), { weight: 60, reps: 8 }, [
      { weight: 60, reps: 8 },
      { weight: 50, reps: 8 },
    ]);
    // Last time's followed weight is the heavier of a tie, 60.
    expect(values(out)).toEqual(["60x8", "50x8", "60x8", "60x8"]);
  });

  it("takes each set's weight from last time when the plan has none yet", () => {
    const out = startingSetRows(rows(0, 10), { weight: 0, reps: 10 }, [
      { weight: 40, reps: 10 },
      { weight: 40, reps: 9 },
    ]);
    expect(values(out)).toEqual(["40x10", "40x10", "40x10"]);
  });

  it("starts from none where the plan's own drop took a bodyweight lift's load to none (Pgm8 L6)", () => {
    // Two misses at 2.5 kg on the belt lower it a plate, to none. Last
    // time's 2.5 kg is the load the plan came down from: the rows start
    // where it came down to, as a lowered weight's do. Logged as filled,
    // the 2.5 kg would undo the drop.
    const pullUps = {
      exerciseId: "pull-ups",
      weight: 0,
      reps: 8,
      lowered: {
        exerciseId: "pull-ups",
        from: 2.5,
        unit: "kg" as const,
        target: 8,
      },
    };
    const last = [
      { weight: 2.5, reps: 6 },
      { weight: 2.5, reps: 5 },
      { weight: 2.5, reps: 5 },
    ];
    expect(values(startingSetRows(rows(0, 8), pullUps, last))).toEqual([
      "0x8",
      "0x8",
      "0x8",
    ]);
    // A record a swap left on another lift says nothing about this one.
    const swapped = { ...pullUps, exerciseId: "chin-ups" };
    expect(values(startingSetRows(rows(0, 8), swapped, last))).toEqual([
      "2.5x8",
      "2.5x8",
      "2.5x8",
    ]);
    // A loaded lift at 0 kg has no weight yet, whatever brought it there.
    const pulldown = {
      ...pullUps,
      exerciseId: "lat-pulldown",
      lowered: { ...pullUps.lowered, exerciseId: "lat-pulldown" },
    };
    expect(values(startingSetRows(rows(0, 8), pulldown, last))).toEqual([
      "2.5x8",
      "2.5x8",
      "2.5x8",
    ]);
  });

  it("is the plan's rows when there was no last time", () => {
    expect(
      values(startingSetRows(rows(60, 8), { weight: 60, reps: 8 }, undefined))
    ).toEqual(["60x8", "60x8", "60x8"]);
  });
});
