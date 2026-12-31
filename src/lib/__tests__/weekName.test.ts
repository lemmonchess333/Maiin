import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import { accountWeek, weekName } from "@/lib/weekName";

/** A training block, as the plan's own week number reads it. */
const block = (startDate: string, durationWeeks = 8) =>
  ({ trainingBlock: { startDate, durationWeeks } }) as unknown as ProgramState;

/** A race plan as it stands on Monday `at`, in week `week` of twelve. */
const racePlan = (at: string, week: number, over: object = {}) =>
  ({
    runDays: [{ weekKey: at }],
    runPlan: {
      raceGoal: { targetDate: "2027-03-28" },
      currentWeek: week - 1,
      totalWeeks: 12,
      ...over,
    },
  }) as unknown as ProgramState;

/* Monday 4 January 2027 is the week under review throughout. */
const WEEK = "2027-01-04";

describe("accountWeek", () => {
  it.each([
    ["the Monday itself", "2027-01-04", 1],
    ["the Thursday of that week", "2027-01-07", 1],
    ["the Friday before", "2027-01-01", 2],
    ["the Saturday before, a week that starts on the Monday", "2027-01-02", 1],
    ["the Sunday before", "2027-01-03", 1],
    ["nine weeks in", "2026-11-09", 9],
    ["the Saturday of the week itself", "2027-01-09", null],
    ["after it", "2027-01-12", null],
    ["an unknown day", null, null],
  ])("someone who joined on %s is in week %s", (_, start, week) => {
    expect(accountWeek(start as string | null, WEEK)).toBe(week);
  });

  it("counts whole weeks over the clocks changing", () => {
    expect(accountWeek("2027-03-22", "2027-03-29")).toBe(2);
    expect(accountWeek("2026-10-19", "2026-10-26")).toBe(2);
  });
});

describe("weekName", () => {
  it("names the first week, and says that it is", () => {
    expect(weekName(WEEK, "2027-01-04", null)).toEqual({
      title: "Week one",
      kicker: "Your first week",
      number: 1,
    });
  });

  it("goes back a week from where a race plan stands", () => {
    // Sunday's header said "Week 8 of 12", and Monday's says 9.
    const name = (state: ProgramState, start = "2026-10-01") =>
      weekName(WEEK, start, state).title;
    expect(name(racePlan("2027-01-11", 9))).toBe("Week eight");
    // The rollover has not run yet.
    expect(name(racePlan(WEEK, 8))).toBe("Week eight");
    // The runs were planned in next week already.
    expect(name(racePlan("2027-01-18", 10))).toBe("Week eight");
    // Someone's first week, on a race plan.
    expect(weekName(WEEK, WEEK, racePlan("2027-01-11", 2))).toMatchObject({
      title: "Week one",
      kicker: "Your first week",
    });
    // A plan that began today did not number last week.
    expect(name(racePlan("2027-01-11", 1))).toBe("Last week");
    // Nor does a recovery week pass for the plan's own.
    expect(
      name(
        racePlan("2027-01-11", 12, {
          phase: "recovery",
          raceGoal: { targetDate: "2027-01-02" },
          recoveryEndDate: "2027-01-25",
        })
      )
    ).toBe("Last week");
  });

  it("writes the numbers out to twelve", () => {
    expect(weekName(WEEK, "2026-10-19", null).title).toBe("Week twelve");
    expect(weekName(WEEK, "2026-10-12", null).title).toBe("Week 13");
  });

  it("goes by the plan's number over the account's", () => {
    /* Joined on a Thursday, so the plan's second week is the account's
       third: Home's header said "Week 2 of 8" that Monday. */
    expect(weekName(WEEK, "2026-12-24", block("2026-12-24"))).toEqual({
      title: "Week two",
      kicker: "Last week",
      number: 2,
    });
    // A second plan starts its own count.
    expect(weekName(WEEK, "2026-01-01", block("2027-01-04")).title).toBe(
      "Week one"
    );
  });

  it("gives no number to days the plan's first week holds as well", () => {
    expect(weekName(WEEK, "2027-01-07", block("2027-01-07"))).toEqual({
      title: "Your first week",
      kicker: "Weekly review",
      number: null,
    });
    // The same with a new plan begun midweek, months in.
    expect(weekName(WEEK, "2026-03-02", block("2027-01-07"))).toEqual({
      title: "Last week",
      kicker: "Weekly review",
      number: null,
    });
  });

  it("does not carry on in the account's count once a block is over", () => {
    expect(weekName(WEEK, "2026-10-01", block("2026-10-05", 4)).number).toBe(
      null
    );
  });

  it("has no number for a week from before the account's first", () => {
    expect(weekName(WEEK, "2027-01-09", null).title).toBe("Last week");
    expect(weekName(WEEK, null, null).title).toBe("Last week");
  });
});
