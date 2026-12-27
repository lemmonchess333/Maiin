/**
 * The streak page's month (Mob1 call 4): logged days, the plan's rest days,
 * days off that are covered and the others, each with the words a screen
 * reader says; the line of dates under the count; and what a chosen day
 * was.
 */
import { describe, it, expect } from "vitest";
import {
  dayWords,
  earliestStreakMonth,
  monthOf,
  streakDatesLine,
  streakMonth,
  streakReadFrom,
} from "../streakCalendar";

const TODAY = "2026-10-27"; // a Tuesday
const KEPT_NONE = { rest: [], off: [] };

describe("streakMonth", () => {
  const month = streakMonth(
    monthOf(TODAY),
    new Set(["2026-10-24", "2026-10-26", "2026-10-27"]),
    { rest: ["2026-10-25"], off: ["2026-10-22"] },
    TODAY
  );
  const day = (date: number) => month.days[date - 1];

  it("is the whole month, titled in full, from a Monday", () => {
    expect(month.title).toBe("October 2026");
    expect(month.days).toHaveLength(31);
    // 1 October 2026 is a Thursday: three blanks before it.
    expect(month.leadingBlanks).toBe(3);
  });

  it("tells a rest day of the plan from a day off, and both from nothing logged", () => {
    expect(day(24)).toMatchObject({
      state: "logged",
      label: "Saturday 24 October, logged",
    });
    expect(day(25)).toMatchObject({
      state: "rest",
      label: "Sunday 25 October, rest day",
    });
    expect(day(22)).toMatchObject({
      state: "off",
      label: "Thursday 22 October, day off",
    });
    expect(day(23)).toMatchObject({
      state: "none",
      label: "Friday 23 October, nothing logged",
    });
  });

  it("says today is today, and marks nothing ahead of it", () => {
    expect(day(27)).toMatchObject({
      state: "logged",
      isToday: true,
      label: "Tuesday 27 October, today, logged",
    });
    expect(day(28)).toMatchObject({
      state: "ahead",
      label: "Wednesday 28 October",
    });
  });

  it("gives a meal priority over a hold", () => {
    const calendar = streakMonth(
      monthOf(TODAY),
      new Set([TODAY]),
      {
        ...KEPT_NONE,
        held: [TODAY, "2026-10-26"],
      },
      TODAY
    );
    expect(calendar.days[26].state).toBe("logged");
    expect(calendar.days[25].state).toBe("held");
  });

  it("says nothing about today before anything is logged: no at-risk day", () => {
    const quiet = streakMonth(monthOf(TODAY), new Set(), KEPT_NONE, TODAY);
    expect(quiet.days[26]).toMatchObject({
      state: "ahead",
      label: "Tuesday 27 October, today",
    });
  });
});

describe("earliestStreakMonth", () => {
  it("is the month the streak's reads reach back to", () => {
    const earliest = earliestStreakMonth(TODAY, 90);
    expect([
      earliest.getFullYear(),
      earliest.getMonth(),
      earliest.getDate(),
    ]).toEqual([2026, 6, 1]);
  });

  // The reads begin on 29 July; that month's earlier days were never
  // read, so they say nothing rather than "nothing logged".
  it("says nothing of the days before the reads begin", () => {
    const readFrom = streakReadFrom(TODAY, 90);
    expect(readFrom).toBe("2026-07-29");
    const july = streakMonth(
      earliestStreakMonth(TODAY, 90),
      new Set(["2026-07-30"]),
      KEPT_NONE,
      TODAY,
      readFrom
    );
    const day = (date: number) => july.days[date - 1];
    expect(day(28).state).toBe("unread");
    expect(day(28).label).toBe("Tuesday 28 July");
    expect(day(29).state).toBe("none");
    expect(day(29).label).toBe("Wednesday 29 July, nothing logged");
    expect(day(30).state).toBe("logged");
  });
});

describe("streakDatesLine", () => {
  const line = (
    streak: number,
    over: {
      todayKept?: boolean;
      off?: string[];
      held?: string[];
      todayKey?: string;
    } = {}
  ) =>
    streakDatesLine({
      streak,
      todayKept: true,
      off: [],
      todayKey: TODAY,
      ...over,
    })?.replace(/\u00A0/g, " ");

  it("runs from the first day to today, naming a month once", () => {
    expect(line(24)).toBe("4–27 October");
    expect(line(40)).toBe("18 September – 27 October");
    expect(line(400)).toBe("23 September 2025 – 27 October 2026");
  });

  it("is open-ended while today is: a last day of yesterday would say it ended", () => {
    expect(line(23, { todayKept: false })).toBe("Since 4 October");
    expect(line(1, { todayKept: false })).toBe("Since 26 October");
  });

  it("says a streak of one day began today", () => {
    expect(line(1)).toBe("Started today");
  });

  it("preserves the actual start date when unlogged days are held", () => {
    const held = ["2026-10-25", "2026-10-26"];
    expect(line(2, { held })).toBe("24–27 October");
    expect(line(1, { held, todayKept: false })).toBe("Since 24 October");
    expect(line(1, { held: [...held, TODAY] })).toBe("Streak on hold");
  });

  it("reassures about yesterday, after the fact and for that day alone", () => {
    expect(line(12, { off: ["2026-10-26"] })).toBe("Yesterday was covered");
    expect(line(12, { off: ["2026-10-20"] })).toBe("16–27 October");
  });

  it("has nothing to say with no streak", () => {
    expect(line(0)).toBeUndefined();
  });
});

describe("dayWords", () => {
  const words = (
    state: Parameters<typeof dayWords>[0]["state"],
    isToday = false,
    streak = 12
  ) => dayWords({ state, isToday }, streak);

  it("leaves a logged day to what was logged", () => {
    expect(words("logged")).toBeNull();
  });

  it("gives a rest day and a day off their own reasons", () => {
    expect(words("rest")).toBe(
      "Your plan’s rest day. It keeps your streak going."
    );
    expect(words("off")).toBe(
      "Nothing logged. One day off in any seven is covered."
    );
    expect(words("none")).toBe("Nothing logged.");
  });

  it("calls today open, or the way to start, and never at risk", () => {
    expect(words("ahead", true)).toBe("Nothing logged yet.");
    expect(words("ahead", true, 0)).toBe(
      "Log a workout, a run or a meal and your streak starts."
    );
  });

  it("says what today makes of a streak that missed yesterday", () => {
    expect(dayWords({ state: "ahead", isToday: true }, 0, 5)).toBe(
      "Log a lift, run or meal today to reach 5 days."
    );
    // Today's words alone: the missed day keeps its own.
    expect(dayWords({ state: "none", isToday: false }, 0, 5)).toBe(
      "Nothing logged."
    );
  });
});
