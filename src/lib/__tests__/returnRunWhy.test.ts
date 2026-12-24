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
/** Back on Monday 1 March 2027 after `daysOff` days. */
const back = (daysOff: number): ComingBack => ({
  lastRun: "2027-02-01",
  back: "2027-03-01",
  daysOff,
  before: {
    longestKm: 20,
    longestMinutes: 120,
    otherMinutes: 150,
    ranHard: true,
    backToBack: false,
  },
});
const SECOND = "2027-03-08";
const THIRD = "2027-03-15";

describe("the first hard session back (F3)", () => {
  it("says to go by feel, whatever week it falls in", () => {
    const tempo = day("2027-04-06", "tempo_20", "tempo", "2027-04-05");
    expect(returnRunWhy(tempo, [tempo], back(28), "km", true)).toBe(
      "Your first harder run since your break. Go by feel, with no pace to hit."
    );
    expect(returnRunWhy(tempo, [tempo], back(28), "km")).toBeNull();
  });
});

describe("back from a pause that was run through (D2)", () => {
  it("says the week is easy, and not that it is shorter", () => {
    const paused = { ...back(7), pausedFrom: "2027-02-08" };
    const week = [
      day("2027-03-01", "easy_40", "easy"),
      day("2027-03-07", "long_12k", "long"),
    ];
    const lines = [
      ...week.map((run) => returnRunWhy(run, week, paused, "km")),
      returnWeekNote(paused, "2027-03-01", week),
    ];
    expect(lines[0]).toBe("First week back. Every run this week is easy.");
    expect(lines[2]).toBe("First week back: every run is easy.");
    expect(lines.join(" ")).not.toMatch(/shorter/);
    const long = day("2027-03-14", "long_12k", "long", SECOND);
    expect(returnRunWhy(long, [long], paused, "km")).toBe(
      "Second week back. The long run is easy, and the plan carries on from here."
    );
  });
});

describe("what a run says in a return week", () => {
  const week = [
    day("2027-03-01", "easy_20", "easy"),
    day("2027-03-03", "easy_40_strides", "easy"),
    day("2027-03-07", "long_12k", "long"),
  ];

  it("welcomes a runner back on the first run after three weeks or more, once", () => {
    const lines = week.map((run) => returnRunWhy(run, week, back(28), "km"));
    expect(lines).toEqual([
      "Welcome back. Your first week is easy, and your long run starts at 12 km.",
      "First week back. This one is easy with a few quick strides.",
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
    ]);
    expect(returnRunWhy(week[0], week, back(28), "mi")).toContain(
      "starts at 7.5 mi."
    );
    expect(returnRunWhy(week[0], week.slice(0, 2), back(28), "km")).toBe(
      "Welcome back. Your first week is easy."
    );
  });

  it("names the strides run of an eased week and the one hard session of the next", () => {
    expect(week.map((run) => returnRunWhy(run, week, back(12), "km"))).toEqual([
      "First week back. Every run is easy, and the week is shorter while you build back up.",
      "First week back. This one is easy with a few quick strides.",
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
    ]);
    const next = [
      day("2027-03-08", "easy_50", "easy", "2027-03-08"),
      day("2027-03-10", "8x200", "intervals", "2027-03-08"),
    ];
    expect(next.map((run) => returnRunWhy(run, next, back(12), "km"))).toEqual([
      null,
      "One harder session this week. The rest is easy.",
    ]);
  });

  it("says nothing of a long run the person picked, or in a week with the race", () => {
    const picked = week.map((run) =>
      run.type === "long" ? { ...run, userOverride: "long_20k" } : run
    );
    expect(returnRunWhy(picked[0], picked, back(28), "km")).toBe(
      "Welcome back. Your first week is easy."
    );
    const race = [...week.slice(0, 2), day("2027-03-07", "10k_race", "race")];
    for (const daysOff of [8, 12, 28])
      for (const run of race)
        expect(returnRunWhy(run, race, back(daysOff), "km")).toBeNull();
  });

  it("counts from the day back: a run missed before it isn't the first", () => {
    const late = { ...back(12), back: "2027-03-03" };
    expect(week.map((run) => returnRunWhy(run, week, late, "km"))).toEqual([
      null,
      "First week back. Every run is easy, and the week is shorter while you build back up.",
      "First week back. The long run is easy and shorter than usual, and the plan builds from here.",
    ]);
  });

  it("says why a later week's long run is shorter, and which week it is", () => {
    const long = (weekKey: string) => [
      day(weekKey, "long_12k", "long", weekKey),
    ];
    expect(returnRunWhy(long(SECOND)[0], long(SECOND), back(12), "km")).toBe(
      "Second week back. The long run is still a little shorter while you build back up."
    );
    expect(returnRunWhy(long(THIRD)[0], long(THIRD), back(17), "km")).toContain(
      "Third week back."
    );
    expect(
      returnRunWhy(long(THIRD)[0], long(THIRD), back(12), "km")
    ).toBeNull();
  });

  it("calls no run-walk week shorter: its sessions are the plan's own", () => {
    const runWalk = [day("2027-03-01", RUN_WALK_TEMPLATE_IDS[0], "easy")];
    expect(returnRunWhy(runWalk[0], runWalk, back(12), "km")).toBe(
      "First week back. Every run this week is easy."
    );
    expect(returnWeekNote(back(12), "2027-03-01", runWalk)).toBe(
      "First week back: every run is easy."
    );
  });

  it("after 7 to 9 days, starts easy and says where the harder session is", () => {
    const holds = [
      day("2027-03-01", "easy_30", "easy"),
      day("2027-03-04", "6x2min", "intervals"),
      day("2027-03-07", "long_18k", "long"),
    ];
    expect(holds.map((run) => returnRunWhy(run, holds, back(8), "km"))).toEqual(
      [
        "First week back. Start with an easy run: the harder session comes later in the week.",
        "One harder session this week. The rest is easy.",
        "First week back. The long run is easy, and no longer than you’ve run lately.",
      ]
    );
    expect(returnWeekNote(back(8), "2027-03-01", holds)).toBe(
      "First week back: one harder session, and the rest is easy."
    );
    expect(returnWeekNote(back(8), "2027-03-01", week)).toBe(
      "First week back: every run is easy."
    );
    expect(returnWeekNote(back(8), SECOND, holds)).toBeNull();
  });

  it("gives the week its own line in the plan's picture, true of its runs", () => {
    const easy = [day(SECOND, "easy_30", "easy", SECOND)];
    const one = [...easy, day(SECOND, "4x1k", "intervals", SECOND)];
    expect(returnWeekNote(back(12), "2027-03-01", week)).toBe(
      "First week back: easy runs and a shorter week while you build back up."
    );
    expect(returnWeekNote(back(12), SECOND, one)).toBe(
      "Second week back: still a little shorter, with one harder session."
    );
    // The plan's session was dropped, or the week never had one.
    expect(returnWeekNote(back(12), SECOND, easy)).toBe(
      "Second week back: still a little shorter, and every run is easy."
    );
    expect(returnWeekNote(back(17), THIRD, one)).toBe(
      "Third week back: still a little shorter, with one harder session."
    );
    expect(returnWeekNote(back(12), THIRD, one)).toBeNull();
    expect(returnWeekNote(null, "2027-03-01", week)).toBeNull();
    // Two sessions the person picked: the line says nothing of them.
    expect(
      returnWeekNote(back(12), SECOND, [...one, { ...one[1], id: "own" }])
    ).toBeNull();
  });

  it("leaves every other run its own reason", () => {
    const next = day(SECOND, "easy_30", "easy", SECOND);
    expect(returnRunWhy(week[0], week, null, "km")).toBeNull();
    expect(returnRunWhy(next, [next], back(12), "km")).toBeNull();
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
