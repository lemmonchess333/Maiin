/**
 * Which week Progress draws before the first session (owner, 6 December
 * 2026, DESIGN_GUIDE §14w): this week while it holds a session, else next
 * week as the Monday rollover leaves it, else this week, bare. Plans are
 * the app's own (`setUpOn`), made on a day of the week holding today.
 */
import { describe, expect, it } from "vitest";
import {
  drawnSessions,
  nextWeekOf,
  pickFirstWeek,
  thisWeekOf,
  weekHoldsSession,
} from "@/lib/firstWeekPicture";
import {
  FREE_RUNNER,
  HYBRID,
  roll,
  setUpOn,
  weekdayKey,
} from "@/test/firstWeekPlans";

const picture = (input: ReturnType<typeof setUpOn>) =>
  pickFirstWeek(thisWeekOf(input), nextWeekOf(input, roll));

const barsOf = (week: ReturnType<typeof thisWeekOf>, sport: "lift" | "run") =>
  week.days.flatMap((day) =>
    drawnSessions(day).filter((session) => session.sport === sport)
  ).length;

describe("the first week's picture", () => {
  it("is this week for a plan made on its Monday", () => {
    const { week, which } = picture(setUpOn(weekdayKey(0)));
    expect(which).toBe("this");
    expect(week.weekKey).toBe(weekdayKey(0));
    expect(barsOf(week, "lift")).toBe(3);
    expect(week.days.filter((day) => day.isToday).map((d) => d.key)).toEqual([
      weekdayKey(0),
    ]);
  });

  it("is this week while one session is still to come in it", () => {
    // Monday, Wednesday and Friday: on Friday, Friday's lift is left.
    const { week, which } = picture(setUpOn(weekdayKey(4)));
    expect(which).toBe("this");
    expect(barsOf(week, "lift")).toBe(1);
    expect(drawnSessions(week.days[4])).toHaveLength(1);
  });

  it("is next week for a plan made after this week's last session day", () => {
    // Saturday: no lift day is left, and seven bare days would say no
    // plan was made.
    const input = setUpOn(weekdayKey(5));
    expect(weekHoldsSession(thisWeekOf(input))).toBe(false);
    const { week, which } = picture(input);
    expect(which).toBe("next");
    expect(week.weekKey).toBe(weekdayKey(7));
    expect(week.days.map((day) => day.key)).toEqual(
      [7, 8, 9, 10, 11, 12, 13].map(weekdayKey)
    );
    // The plan's own week, on its own days.
    expect(barsOf(week, "lift")).toBe(3);
    expect(week.lifts).toEqual({ done: 0, planned: 3 });
    expect(week.days.map((day) => drawnSessions(day).length)).toEqual([
      1, 0, 1, 0, 1, 0, 0,
    ]);
  });

  it("carries the runs a plan dates into next week, through the rollover", () => {
    const { week, which } = picture(setUpOn(weekdayKey(6), HYBRID));
    // Sunday may still hold a run of the plan; either way a week with
    // sessions is drawn, lifts and runs both.
    expect(weekHoldsSession(week)).toBe(true);
    if (which === "next") {
      expect(barsOf(week, "lift")).toBe(3);
      expect(barsOf(week, "run")).toBeGreaterThan(0);
      expect(week.runs.planned).toBe(barsOf(week, "run"));
    }
  });

  it("is this week, bare, for someone no plan dates a session for", () => {
    const input = setUpOn(weekdayKey(5), FREE_RUNNER);
    const { week, which } = picture(input);
    expect(which).toBe("this");
    expect(weekHoldsSession(week)).toBe(false);
    expect(week.runner).toBe(true);
  });

  it("is this week with no plan or no profile to roll", () => {
    const today = weekdayKey(5);
    expect(nextWeekOf({ today, profile: null, programState: null }, roll)).toBe(
      null
    );
    const bare = { today, profile: null, programState: null };
    expect(picture(bare as ReturnType<typeof setUpOn>).which).toBe("this");
  });

  it("draws a session to do, under way or done, and no other", () => {
    const { week } = picture(setUpOn(weekdayKey(0)));
    const states = new Set(
      week.days.flatMap((day) => drawnSessions(day).map((s) => s.state))
    );
    for (const state of states)
      expect(["planned", "today", "in-progress", "done"]).toContain(state);
  });
});
