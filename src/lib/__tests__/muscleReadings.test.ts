import { describe, it, expect } from "vitest";
import {
  andList,
  belowRangeNote,
  muscleWeekSubtitle,
  muscleWeekView,
  muscleWeekReading,
  musclesSoFarReading,
  rangeText,
  sessionMuscleSentence,
  sessionSetsText,
  setsCount,
  weekVerdict,
} from "../muscleReadings";

const RANGE = { mv: 4, low: 10, high: 20 };

describe("the workout card's words", () => {
  it("names the main work, then the muscles that only helped", () => {
    expect(
      sessionMuscleSentence([
        { muscle: "Quads", main: 6, helping: 0 },
        { muscle: "Hamstrings", main: 4, helping: 0 },
        { muscle: "Glutes", main: 0, helping: 10 },
        { muscle: "Lats", main: 3, helping: 2 },
        { muscle: "LowerBack", main: 0, helping: 4 },
      ])
    ).toBe(
      "Quads, hamstrings and lats did the main work. Glutes and lower back helped."
    );
  });

  it("counts the rest past four main and four helping muscles", () => {
    expect(
      sessionMuscleSentence([
        { muscle: "Quads", main: 6, helping: 0 },
        { muscle: "Hamstrings", main: 5, helping: 0 },
        { muscle: "Chest", main: 4, helping: 0 },
        { muscle: "Lats", main: 3, helping: 0 },
        { muscle: "Biceps", main: 2, helping: 0 },
        { muscle: "Calves", main: 1, helping: 0 },
        { muscle: "Glutes", main: 0, helping: 4 },
        { muscle: "Triceps", main: 0, helping: 3 },
        { muscle: "FrontDelts", main: 0, helping: 2 },
        { muscle: "RearDelts", main: 0, helping: 1 },
        { muscle: "SideDelts", main: 0, helping: 1 },
        { muscle: "UpperBack", main: 0, helping: 1 },
      ])
    ).toBe(
      "Quads, hamstrings, chest, lats and 2 more did the main work. Glutes, triceps, front delts, rear delts and 2 more helped."
    );
  });

  /* "Lats, biceps, front delts, triceps and 1 more" hid the chest behind
     three words where its name takes one (build 38). */
  it("names the last muscle rather than counting it as 1 more", () => {
    expect(
      sessionMuscleSentence([
        { muscle: "Lats", main: 9, helping: 0 },
        { muscle: "Biceps", main: 6, helping: 0 },
        { muscle: "FrontDelts", main: 5, helping: 0 },
        { muscle: "Triceps", main: 4, helping: 0 },
        { muscle: "Chest", main: 3, helping: 0 },
        { muscle: "RearDelts", main: 0, helping: 4 },
        { muscle: "UpperBack", main: 0, helping: 3 },
      ])
    ).toBe(
      "Lats, biceps, front delts, triceps and chest did the main work. Rear delts and upper back helped."
    );
  });

  it("says nothing of a session that worked no muscle it knows", () => {
    expect(sessionMuscleSentence([])).toBeNull();
    expect(
      sessionMuscleSentence([{ muscle: "Glutes", main: 0, helping: 3 }])
    ).toBe("Glutes helped.");
  });

  it("counts the sets today, main and helping", () => {
    expect(sessionSetsText(4, 6)).toBe("4 main sets · 6 helping");
    expect(sessionSetsText(1, 0)).toBe("1 main set");
    expect(sessionSetsText(0, 2.5)).toBe("2.5 helping sets");
    expect(setsCount(1)).toBe("1 set");
    expect(rangeText(RANGE)).toBe("10–20");
  });

  it("has a number to aim for while the week is going, and is short only once it has ended", () => {
    expect(weekVerdict(8, RANGE, { ended: false }).text).toBe("aim for 10");
    expect(weekVerdict(8, RANGE, { ended: true }).text).toBe("2 short");
    expect(weekVerdict(12, RANGE, { ended: false }).text).toBe("on target");
    expect(weekVerdict(24, RANGE, { ended: true }).text).toBe("over 20");
    for (const ended of [false, true]) {
      expect(weekVerdict(0, RANGE, { ended }).text).not.toMatch(/behind/);
    }
  });
});

describe("Progress's line", () => {
  const row = (
    muscle: Parameters<typeof muscleWeekReading>[0][number]["muscle"],
    status: "low" | "optimal" | "high"
  ) => ({ muscle, status });

  it("says how many are on target and names the ones below", () => {
    expect(
      muscleWeekReading([
        row("Chest", "optimal"),
        row("Lats", "optimal"),
        row("Quads", "low"),
        row("Calves", "low"),
        row("Abs", "high"),
      ])
    ).toBe("2 of 5 muscles on target. Quads and calves are below their range.");
    expect(
      muscleWeekReading([row("Chest", "optimal"), row("Quads", "low")])
    ).toBe("1 of 2 muscles on target. Quads is below its range.");
  });

  it("counts the ones below past three, which the rows then name", () => {
    expect(
      muscleWeekReading([
        row("Chest", "optimal"),
        row("Quads", "low"),
        row("Calves", "low"),
        row("Abs", "low"),
        row("Biceps", "low"),
      ])
    ).toBe("1 of 5 muscles on target. 4 are below their range.");
  });

  it("names the ones above when none is below", () => {
    expect(
      muscleWeekReading([row("Chest", "optimal"), row("Quads", "high")])
    ).toBe("1 of 2 muscles on target. Quads is above its range.");
  });

  it("says when every muscle is on target", () => {
    expect(
      muscleWeekReading([
        row("Chest", "optimal"),
        row("Lats", "optimal"),
        row("Quads", "optimal"),
      ])
    ).toBe("All 3 muscles on target.");
    expect(muscleWeekReading([])).toBeNull();
  });

  it("counts the muscles trained before the first full week", () => {
    expect(musclesSoFarReading(6, 14)).toBe(
      "You’ve trained 6 of 14 muscles so far."
    );
    expect(musclesSoFarReading(14, 14)).toBe(
      "You’ve trained all 14 muscles so far."
    );
  });

  it("says how far under its floor a below row is, a week", () => {
    expect(belowRangeNote(8, RANGE, 4)).toBe("2 sets a week short");
    expect(belowRangeNote(9, RANGE, 1)).toBe("1 set short");
    expect(belowRangeNote(0, RANGE, 1)).toBe("No sets last week");
    expect(belowRangeNote(0, RANGE, 4)).toBe("No sets in 4 weeks");
    expect(andList(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("Progress's card states", () => {
  const judged = (setsPerWeek: number) => ({
    muscle: "Quads" as const,
    setsPerWeek,
    landmark: RANGE,
    status: setsPerWeek < 10 ? ("low" as const) : ("optimal" as const),
  });

  it("shows the muscles so far before the first full week, or waits", () => {
    expect(
      muscleWeekView({ rows: [], weeks: 0, firstWeek: false, soFar: [] })
    ).toEqual({ state: "waiting" });
    expect(
      muscleWeekView({
        rows: [],
        weeks: 0,
        firstWeek: false,
        soFar: [
          { muscle: "Chest", sets: 2 },
          { muscle: "Quads", sets: 5 },
          { muscle: "Abs", sets: 0 },
        ],
      })
    ).toEqual({
      state: "soFar",
      line: "You’ve trained 2 of 14 muscles so far.",
      trained: [
        { muscle: "Quads", sets: 5 },
        { muscle: "Chest", sets: 2 },
      ],
    });
  });

  it("settles over the first full week and judges after it", () => {
    const rows = [judged(4)];
    expect(
      muscleWeekView({ rows, weeks: 1, firstWeek: true, soFar: [] })
    ).toMatchObject({ state: "settling" });
    expect(
      muscleWeekView({ rows, weeks: 1, firstWeek: false, soFar: [] })
    ).toMatchObject({
      state: "judged",
      line: "0 of 1 muscle on target. Quads is below its range.",
      below: rows,
    });
    expect(
      muscleWeekView({ rows: [], weeks: 2, firstWeek: false, soFar: [] })
    ).toEqual({ state: "none" });
  });

  it("names the weeks the card reads", () => {
    expect(muscleWeekSubtitle(0, "Build muscle")).toBe(
      "Ranges after your first full week. Your focus: Build muscle."
    );
    expect(muscleWeekSubtitle(1, "Get stronger")).toBe(
      "Your last full week. Your focus: Get stronger."
    );
    expect(muscleWeekSubtitle(4, "Build muscle")).toBe(
      "Weekly average, 4 weeks. Your focus: Build muscle."
    );
  });
});
