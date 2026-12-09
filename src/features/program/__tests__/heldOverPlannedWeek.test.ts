/**
 * A week held to the one planned before it (Run24 (6), Eng1 call 13):
 * 15% over its minutes and a rung over its long run at most, shortening
 * only (engine audit, 30 November 2026, R2).
 */
import { describe, it, expect } from "vitest";
import { heldOverPlannedWeek } from "../runScheduler";
import { plannedRunMinutes } from "../runTimeLimits";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "../programTypes";

const run = (
  dayIndex: number,
  templateId: string,
  over: Partial<ScheduledRunDay> = {}
): ScheduledRunDay => ({
  dayIndex,
  templateId,
  type: templateId.startsWith("long") ? "long" : "easy",
  weekKey: "2026-06-29",
  status: "planned",
  ...over,
});
const minutes = (week: readonly ScheduledRunDay[]) =>
  week.reduce(
    (n, r) =>
      n +
      plannedRunMinutes(
        RUN_TEMPLATES.find((t) => t.id === r.templateId)!,
        null
      ),
    0
  );
const ids = (week: readonly ScheduledRunDay[]) => week.map((r) => r.templateId);

describe("heldOverPlannedWeek", () => {
  const reentry = [run(2, "easy_30"), run(4, "easy_30"), run(0, "long_6k")];

  it("holds the long run to a rung over last week's, and the week to 15%", () => {
    const full = [run(2, "easy_50"), run(4, "easy_50"), run(0, "long_10k")];
    const held = heldOverPlannedWeek(full, reentry, null);
    expect(ids(held)).toContain("long_8k");
    expect(minutes(held)).toBeLessThanOrEqual(minutes(reentry) * 1.15 + 10);
    expect(minutes(held)).toBeLessThan(minutes(full));
  });

  it("never lengthens a week", () => {
    const lighter = [run(2, "easy_30"), run(4, "easy_30"), run(0, "long_6k")];
    const big = [run(2, "easy_60"), run(4, "easy_60"), run(0, "long_14k")];
    expect(heldOverPlannedWeek(lighter, big, null)).toEqual(lighter);
  });

  it("reads a part week at this week's count", () => {
    // Planned from Saturday: one run left of last week's three.
    const part = [run(0, "long_6k")];
    const full = [run(2, "easy_30"), run(4, "easy_30"), run(0, "long_8k")];
    expect(ids(heldOverPlannedWeek(full, part, null))).toEqual(ids(full));
  });

  it("leaves a run done, moved or chosen as it is", () => {
    const full = [
      run(2, "easy_50"),
      run(4, "easy_50"),
      run(0, "long_10k", { userOverride: "long_10k" }),
    ];
    expect(ids(heldOverPlannedWeek(full, reentry, null))).toContain("long_10k");
  });
});
