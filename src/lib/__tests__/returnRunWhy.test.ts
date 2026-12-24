import { describe, expect, it } from "vitest";
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { returnRunWhy } from "../returnRunWhy";
import { runSessionPresentation } from "../runSessionExplainer";

/** The week of Monday 1 March 2027. */
const day = (
  date: string,
  templateId: string,
  type: string,
  weekKey = "2027-03-01"
): ScheduledRunDay => ({
  id: `${date}-${templateId}`,
  date,
  weekKey,
  dayIndex: 0,
  templateId,
  type,
});
const back = (step: ComingBack["step"]): ComingBack => ({
  lastRun: "2027-02-01",
  back: "2027-03-01",
  step,
});

describe("what a run says in a return week", () => {
  const week = [
    day("2027-03-01", "easy_20", "easy"),
    day("2027-03-03", "easy_40_strides", "easy"),
    day("2027-03-07", "long_12k", "long"),
  ];

  it("welcomes a runner back on the first run after three weeks or more, once", () => {
    const lines = week.map((run) =>
      returnRunWhy(run, week, back("detrained"), "km")
    );
    expect(lines).toEqual([
      "Welcome back. Your first week is easy, and your long run starts at 12 km.",
      null,
      null,
    ]);
    expect(returnRunWhy(week[0], week, back("detrained"), "mi")).toContain(
      "starts at 7.5 mi."
    );
    expect(
      returnRunWhy(week[0], week.slice(0, 2), back("detrained"), "km")
    ).toBe("Welcome back. Your first week is easy.");
  });

  it("names the strides run of an eased week and the one hard session of the next", () => {
    expect(
      week.map((run) => returnRunWhy(run, week, back("eased"), "km"))
    ).toEqual([
      null,
      "First week back. This one is easy with a few quick strides.",
      null,
    ]);
    const next = [
      day("2027-03-08", "easy_50", "easy", "2027-03-08"),
      day("2027-03-10", "8x200", "intervals", "2027-03-08"),
    ];
    expect(
      next.map((run) => returnRunWhy(run, next, back("eased"), "km"))
    ).toEqual([null, "One harder session this week. The rest is easy."]);
  });

  it("leaves every other run its own reason", () => {
    expect(returnRunWhy(week[0], week, null, "km")).toBeNull();
    expect(returnRunWhy(week[1], week, back("hold"), "km")).toBeNull();
    const input = {
      type: "easy",
      templateId: "easy_40_strides",
      currentWeek: 8,
      totalWeeks: 12,
      distance: "10k",
    };
    const own = runSessionPresentation(input);
    expect(own.purpose).not.toBeNull();
    expect(runSessionPresentation({ ...input, returning: null })).toEqual(own);
    expect(runSessionPresentation({ ...input, returning: "Easy." })).toEqual({
      ...own,
      purpose: "Easy.",
    });
  });
});
