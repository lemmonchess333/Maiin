import { describe, it, expect } from "vitest";

import { effortCueFor, effortQuestion } from "../effortCue";
import type { MovementCategory } from "@/lib/exerciseMovementCategory";

/** A real catalogue exercise in a given slot: the cue reads the catalogue
 *  (whether it is an isolation, what equipment it uses) through
 *  `exerciseRole`, so these name exercises rather than bare categories. */
const ex = (
  exerciseId: string,
  movementCategory: MovementCategory,
  isAccessory?: boolean
) => ({ exerciseId, movementCategory, isAccessory });

const last = { isLastSet: true, deloadWeek: false };
const notLast = { isLastSet: false, deloadWeek: false };

describe("effortCueFor (backlog #4 — effort cues as words)", () => {
  it("main lifts get the reserve cue with a tooltip, on every set", () => {
    for (const opts of [notLast, last]) {
      const cue = effortCueFor(ex("squat", "knee_dominant", false), opts);
      expect(cue?.kind).toBe("reserve");
      expect(cue?.text).toBe("Finish with 2 reps to spare");
      expect(cue?.tooltip).toContain("2 more clean reps");
    }
  });

  it("an isolation gets the push cue on the LAST set only", () => {
    expect(
      effortCueFor(ex("db-curl", "arms_biceps", true), notLast)
    ).toBeNull();
    const cue = effortCueFor(ex("rope-tricep-pushdown", "arms_triceps"), last);
    expect(cue?.kind).toBe("push");
    expect(cue?.text).toBe("Last set. OK to go to your limit.");
    expect(cue?.tooltip).toBeUndefined();
  });

  it("reaches the isolations the arm categories missed", () => {
    // The lateral raise sits in vertical_push beside the overhead press, so
    // no category test could tell them apart; the catalogue can (Lift4).
    for (const [id, cat] of [
      ["lateral-raise", "vertical_push"],
      ["seated-leg-curl", "hip_dominant"],
      ["leg-extension", "knee_dominant"],
      ["cable-fly", "horizontal_push"],
    ] as const) {
      expect(effortCueFor(ex(id, cat, true), last)?.kind).toBe("push");
    }
  });

  it("pushes a supporting compound's last set only on a machine", () => {
    expect(
      effortCueFor(ex("leg-press", "knee_dominant", true), last)?.kind
    ).toBe("push");
    expect(
      effortCueFor(ex("leg-press", "knee_dominant", true), notLast)?.kind
    ).toBe("reserve");
    // The same machine as the day's main lift keeps its reps to spare.
    expect(
      effortCueFor(ex("leg-press", "knee_dominant", false), last)?.kind
    ).toBe("reserve");
  });

  it("never pushes a free-weight compound or a main press to the limit", () => {
    for (const [id, cat, accessory] of [
      ["romanian-deadlift", "hip_dominant", true],
      ["barbell-row", "horizontal_pull", true],
      ["overhead-press", "vertical_push", false],
      ["bench-press", "horizontal_push", undefined],
    ] as const) {
      expect(effortCueFor(ex(id, cat, accessory), last)?.kind).toBe("reserve");
    }
  });

  it("core gets no cue (timed holds make rep-reserve language nonsense)", () => {
    expect(effortCueFor(ex("plank", "core", true), last)).toBeNull();
    expect(effortCueFor(ex("cable-crunch", "core", true), last)).toBeNull();
  });

  it("the step-back week overrides everything", () => {
    for (const exercise of [
      ex("squat", "knee_dominant"),
      ex("db-curl", "arms_biceps", true),
      ex("plank", "core", true),
    ]) {
      const cue = effortCueFor(exercise, { isLastSet: true, deloadWeek: true });
      expect(cue?.kind).toBe("deload");
      expect(cue?.text).toBe("Lighter week. Keep everything comfortably easy.");
    }
  });
});

describe("effortQuestion", () => {
  it("asks in the plan's words, five whole answers in a set and halves in its correction", () => {
    const { title, whole, halves } = effortQuestion(false);
    expect(title).toBe("Reps to spare");
    expect(whole).toEqual([
      { value: 6, label: "4+" },
      { value: 7, label: "3" },
      { value: 8, label: "2" },
      { value: 9, label: "1" },
      { value: 10, label: "0" },
    ]);
    // In the scale's order, and every half with a range of its own.
    expect(halves.map(({ value }) => value)).toEqual([
      6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10,
    ]);
    expect(new Set(halves.map(({ label }) => label)).size).toBe(9);
  });

  it("asks a hold in the scale's own numbers, since it has no reps to spare", () => {
    const { title, whole } = effortQuestion(true);
    expect(title).toBe("Effort out of 10");
    expect(whole.map(({ label }) => label)).toEqual(["6", "7", "8", "9", "10"]);
  });
});
