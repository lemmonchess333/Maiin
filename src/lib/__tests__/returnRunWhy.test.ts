import { describe, expect, it } from "vitest";
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { RUN_WALK_TEMPLATE_IDS } from "../workoutTemplates";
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
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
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
      "First week back. Every run is easy, and the week is shorter while you build back up.",
      "First week back. This one is easy with a few quick strides.",
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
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
      "First week back. Every run is easy, and the week is shorter while you build back up.",
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
    ]);
  });

  it("says why the second week's long run is shorter, where it is", () => {
    const next = [day("2027-03-14", "long_12k", "long", "2027-03-08")];
    expect(returnRunWhy(next[0], next, back("eased"), "km")).toBe(
      "Second week back. The long run is easy, and the plan carries on from here."
    );
    expect(returnRunWhy(next[0], next, back("reduced"), "km")).toBe(
      "Second week back. The long run is still a little shorter while you build back up."
    );
  });

  it("calls no run-walk week shorter: its sessions are the plan's own", () => {
    const runWalk = [day("2027-03-01", RUN_WALK_TEMPLATE_IDS[0], "easy")];
    expect(returnRunWhy(runWalk[0], runWalk, back("eased"), "km")).toBe(
      "First week back. Every run this week is easy."
    );
    expect(returnWeekNote(back("eased"), "2027-03-01", runWalk)).toBe(
      "First week back: every run is easy."
    );
  });

  it("says a held week is held", () => {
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
      "First week back: easy runs and a shorter week while you build back up."
    );
    expect(returnWeekNote(back("eased"), "2027-03-08")).toBe(
      "Second week back: one harder session, and the rest is easy."
    );
    expect(returnWeekNote(back("reduced"), "2027-03-08")).toBe(
      "Second week back: still a little shorter, with one harder session."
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
