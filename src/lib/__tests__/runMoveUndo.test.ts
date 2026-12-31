import { describe, expect, it } from "vitest";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { canUndoMove, planUndo, type MoveSnapshot } from "../runMoveUndo";
import { computeRunMove, runDaysAfterMove } from "../runReschedule";

const thursday: ScheduledRunDay = {
  id: "tempo",
  dayIndex: 4,
  date: "2026-10-29",
  weekKey: "2026-10-26",
  templateId: "tempo_30",
  type: "tempo",
  status: "planned",
  completed: false,
};
const saturday: ScheduledRunDay = {
  ...thursday,
  date: "2026-10-31",
  dayIndex: 6,
  movedFromDate: thursday.date,
  movedToDate: "2026-10-31",
  clashesWithLift: false,
};
const before: MoveSnapshot = {
  todayKey: "2026-10-28",
  layout: Array.from({ length: 7 }, (_, day) => ({
    day,
    type: day === 5 ? "lift" : "rest",
  })),
  runs: [thursday],
  logged: [],
};
const after: MoveSnapshot = { ...before, runs: [saturday] };

describe("Undo a dated run move", () => {
  it("offers Undo only against the committed move and clears its markers on return", () => {
    const receipt = planUndo(before, "tempo", 6)!;
    expect(receipt).toMatchObject({ id: "tempo", day: 4, from: "2026-10-29" });
    expect(canUndoMove(receipt, before)).toBe(false);
    expect(canUndoMove(receipt, after)).toBe(true);
    const restored = {
      ...saturday,
      ...computeRunMove(saturday, receipt.day, after.layout),
    };
    expect(restored).toMatchObject(thursday);
    expect(restored.movedFromDate).toBeUndefined();
    expect(restored.movedToDate).toBeUndefined();
    expect(canUndoMove(receipt, { ...after, runs: [restored] })).toBe(false);
  });

  it("rolls a second move back one step, restoring the previous lift clash", () => {
    const friday: ScheduledRunDay = {
      ...saturday,
      dayIndex: 5,
      date: "2026-10-30",
      movedToDate: "2026-10-30",
      clashesWithLift: true,
    };
    const receipt = planUndo({ ...before, runs: [friday] }, "tempo", 6)!;
    expect(receipt).toMatchObject({ day: 5, from: "2026-10-30" });
    expect(canUndoMove(receipt, after)).toBe(true);
    expect({
      ...saturday,
      ...computeRunMove(saturday, receipt.day, after.layout),
    }).toEqual(friday);
  });

  it("undoes a swap by changing the two places back (D4)", () => {
    const easy: ScheduledRunDay = {
      ...thursday,
      id: "easy",
      templateId: "easy_30",
      type: "easy",
      dayIndex: 6,
      date: "2026-10-31",
    };
    const both = { ...before, runs: [thursday, easy] };
    const receipt = planUndo(both, "tempo", 6, easy)!;
    const swapped: MoveSnapshot = {
      ...both,
      runs: runDaysAfterMove(both.runs, thursday, 6, both.layout, easy)!,
    };
    expect(canUndoMove(receipt, both)).toBe(false);
    expect(canUndoMove(receipt, swapped)).toBe(true);
    // Once either run is done, the pair must stay put.
    expect(
      canUndoMove(receipt, { ...swapped, doneIds: new Set(["tempo"]) })
    ).toBe(false);
    expect(
      canUndoMove(receipt, { ...swapped, doneIds: new Set(["easy"]) })
    ).toBe(false);
  });

  it("cannot return to a missing, undated, past or unchanged slot", () => {
    expect(planUndo(before, "other", 6)).toBeNull();
    expect(
      planUndo(
        { ...before, runs: [{ ...thursday, date: undefined }] },
        "tempo",
        6
      )
    ).toBeNull();
    expect(
      planUndo({ ...before, todayKey: "2026-10-30" }, "tempo", 6)
    ).toBeNull();
    expect(planUndo(before, "tempo", 4)).toBeNull();
  });

  it("drops the offer after midnight, a layout edit, a new occupant, or a changed prescription", () => {
    const receipt = planUndo(before, "tempo", 6)!;
    const changes: Partial<MoveSnapshot>[] = [
      { todayKey: "2026-10-29" },
      {
        layout: after.layout.map((d) =>
          d.day === 4 ? { ...d, type: "both" } : d
        ),
      },
      { runs: [] },
      { runs: [saturday, { ...thursday, id: "other" }] },
      { runs: [{ ...saturday, userOverride: "easy_30" }] },
      { runs: [{ ...saturday, completed: true }] },
    ];
    for (const change of changes)
      expect(canUndoMove(receipt, { ...after, ...change })).toBe(false);
  });

  // A move of the week's only run changes the completion-evidence window.
  // A new receipt on either side makes the previously reviewed move stale.
  it.each([
    ["previous", "2026-10-29"],
    ["new", "2026-10-31"],
  ])(
    "refuses a stale receipt if a saved run has arrived on the %s day",
    (_position, day) => {
      const receipt = planUndo(before, "tempo", 6)!;
      const completedAt = new Date(day + "T10:00:00Z");
      expect(
        canUndoMove(receipt, {
          ...after,
          logged: [
            {
              id: "completed",
              day,
              activityType: "freerun",
              distance: 5000,
              duration: 1800,
              avgPace: 360,
              elevationGain: 10,
              calories: 350,
              relativeEffort: null,
              completedAt,
              savedAtSeconds: completedAt.getTime() / 1000,
            },
          ],
        })
      ).toBe(false);
    }
  );
});
