/** D1: what weeks of "My week is crowded" in a row do to the plan. */
import { describe, expect, it } from "vitest";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { keepsEasyFirst, longRunHeld } from "../crowdedRunWeeks";
import type { ScheduledRunDay } from "../programTypes";

const MONDAYS = [
  "2026-08-31",
  "2026-09-07",
  "2026-09-14",
  "2026-09-21",
  "2026-09-28",
];

const run = (templateId: string, out = false): ScheduledRunDay =>
  ({
    dayIndex: 0,
    templateId,
    type: RUN_TEMPLATES.find((t) => t.id === templateId)!.type,
    status: out ? "skipped" : "planned",
    ...(out && { skipReason: "crowded" }),
  }) as unknown as ScheduledRunDay;

/** A week of a tempo, an easy run and a long run. */
const week = (at: number, long: string, out: ("tempo" | "easy")[] = []) => ({
  weekKey: MONDAYS[at],
  runDays: [
    run("tempo_40", out.includes("tempo")),
    run("easy_40", out.includes("easy")),
    run(long),
  ],
});
const next = (at: number, long: string) =>
  week(at, long).runDays.map((day) => ({ ...day, weekKey: MONDAYS[at] }));
const longOf = (days: readonly ScheduledRunDay[]) =>
  days.find((day) => day.type === "long")?.templateId;

describe("keepsEasyFirst", () => {
  it("is every other week from the third in a row", () => {
    const first = week(0, "long_14k", ["easy"]);
    const second = week(1, "long_16k", ["easy"]);
    const third = week(2, "long_16k", ["tempo"]);
    expect(keepsEasyFirst([], MONDAYS[0])).toBe(false);
    expect(keepsEasyFirst([first], MONDAYS[1])).toBe(false);
    expect(keepsEasyFirst([first, second], MONDAYS[2])).toBe(true);
    expect(keepsEasyFirst([first, second, third], MONDAYS[3])).toBe(false);
  });

  it("starts again after a week that followed the plan", () => {
    const weeks = [
      week(0, "long_14k", ["easy"]),
      week(1, "long_16k"),
      week(2, "long_16k", ["easy"]),
    ];
    expect(keepsEasyFirst(weeks, MONDAYS[3])).toBe(false);
    expect(keepsEasyFirst(undefined, MONDAYS[3])).toBe(false);
  });
});

describe("longRunHeld", () => {
  const cut = (at: number, long: string) => week(at, long, ["easy"]);

  it("holds the long run after two crowded weeks, not after one", () => {
    expect(
      longOf(longRunHeld(next(1, "long_16k"), [cut(0, "long_14k")], MONDAYS[1]))
    ).toBe("long_16k");
    const held = longRunHeld(
      next(2, "long_18k"),
      [cut(0, "long_14k"), cut(1, "long_16k")],
      MONDAYS[2]
    );
    expect(longOf(held)).toBe("long_16k");
    // The other runs are the plan's.
    expect(held.slice(0, 2)).toEqual(next(2, "long_18k").slice(0, 2));
  });

  it("climbs a step at a time once a week follows the plan", () => {
    const weeks = [cut(0, "long_14k"), cut(1, "long_16k"), week(2, "long_16k")];
    expect(longOf(longRunHeld(next(3, "long_22k"), weeks, MONDAYS[3]))).toBe(
      "long_18k"
    );
  });

  it("leaves a shorter long run, and a plan never crowded, as they are", () => {
    const shorter = next(2, "long_12k");
    expect(
      longRunHeld(shorter, [cut(0, "long_14k"), cut(1, "long_16k")], MONDAYS[2])
    ).toBe(shorter);
    const own = next(2, "long_18k");
    expect(
      longRunHeld(own, [week(0, "long_14k"), week(1, "long_16k")], MONDAYS[2])
    ).toBe(own);
  });
});
