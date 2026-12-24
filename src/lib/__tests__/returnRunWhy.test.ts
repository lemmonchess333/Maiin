import { describe, expect, it } from "vitest";
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { returnRunWhy, returnWeekNote } from "../returnRunWhy";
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

describe("the first hard session back (F3)", () => {
  it("says to go by feel, whatever week it falls in", () => {
    const tempo = day("2027-04-06", "tempo_20", "tempo", "2027-04-05");
    expect(returnRunWhy(tempo, [tempo], back("detrained"), "km", true)).toBe(
      "Your first harder run since your break. Go by feel, with no pace to hit."
    );
    expect(returnRunWhy(tempo, [tempo], back("detrained"), "km")).toBeNull();
  });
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
      "First week back. An easy run like the rest of this week.",
      "First week back. The long run is short and easy, and the plan builds from here.",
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
      "First week back. Every run this week is easy.",
      "First week back. This one is easy with a few quick strides.",
      "First week back. The long run is short and easy, and the plan builds from here.",
    ]);
    const next = [
      day("2027-03-08", "easy_50", "easy", "2027-03-08"),
      day("2027-03-10", "8x200", "intervals", "2027-03-08"),
    ];
    expect(
      next.map((run) => returnRunWhy(run, next, back("eased"), "km"))
    ).toEqual([null, "One harder session this week. The rest is easy."]);
  });

  it("says nothing of a long run the person picked, or in a week with the race", () => {
    const picked = week.map((run) =>
      run.type === "long" ? { ...run, userOverride: "long_20k" } : run
    );
    expect(returnRunWhy(picked[0], picked, back("detrained"), "km")).toBe(
      "Welcome back. Your first week is easy."
    );
    const race = [...week.slice(0, 2), day("2027-03-07", "10k_race", "race")];
    for (const step of ["hold", "eased", "detrained"] as const)
      for (const run of race)
        expect(returnRunWhy(run, race, back(step), "km")).toBeNull();
  });

  it("counts from the day back: a run missed before it isn't the first", () => {
    const late = { ...back("eased"), back: "2027-03-03" };
    expect(week.map((run) => returnRunWhy(run, week, late, "km"))).toEqual([
      null,
      "First week back. Every run this week is easy.",
      "First week back. The long run is short and easy, and the plan builds from here.",
    ]);
  });

  it("says a held long run and a held week are held", () => {
    const next = [day("2027-03-14", "long_12k", "long", "2027-03-08")];
    expect(returnRunWhy(next[0], next, back("eased"), "km")).toBe(
      "Your long run holds steady this week, a week after coming back."
    );
    expect(
      week.map((run) => returnRunWhy(run, week, back("hold"), "km"))
    ).toEqual([
      "After a few days off, this week stays where you left it.",
      null,
      null,
    ]);
  });

  it("gives the week its own line in the plan's picture", () => {
    expect(returnWeekNote(back("eased"), "2027-03-01")).toBe(
      "First week back: every run is easy."
    );
    expect(returnWeekNote(back("eased"), "2027-03-08")).toBe(
      "Second week back: one harder session, and the rest is easy."
    );
    expect(returnWeekNote(back("eased"), "2027-03-15")).toBeNull();
    expect(returnWeekNote(null, "2027-03-01")).toBeNull();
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
