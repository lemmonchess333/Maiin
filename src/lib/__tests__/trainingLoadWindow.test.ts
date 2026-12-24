/**
 * Whether Progress offers its "Fitness and form" row. The row is decided
 * from the sessions' days, before the model that draws the card is loaded,
 * so the two have to agree or the row opens nothing.
 */
import { describe, expect, it } from "vitest";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import { computeHybridTrainingLoad } from "../hybridTrainingLoad";
import { hasTrainingLoad } from "../trainingLoadWindow";

const TODAY = "2026-10-20";
const key = (daysAgo: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), -daysAgo));

const run = (daysAgo: number) => ({
  day: key(daysAgo),
  date: key(daysAgo),
  duration: 2400,
  distance: 8000,
  activityType: "easy",
  type: "run",
  relativeEffort: null,
  isInvalid: false,
  savedAnyway: false,
});

describe("hasTrainingLoad", () => {
  it.each([
    ["nothing saved", []],
    ["six days, all in one week", [0, 1, 2, 3, 4, 5]],
    ["four days over a month", [0, 9, 18, 27]],
    ["five days, the first 12 days ago", [0, 3, 6, 9, 12]],
    ["five days, the first 13 days ago", [0, 3, 6, 9, 13]],
    ["five days, the first 14 days ago", [0, 3, 6, 9, 14]],
    ["five days, all before the last six weeks", [43, 46, 50, 60, 70]],
    ["five days, one of them older", [0, 5, 10, 20, 60]],
    ["twelve steady weeks", Array.from({ length: 28 }, (_, i) => i * 3)],
  ])("agrees with the model about %s", (_, daysAgo) => {
    const drawn =
      computeHybridTrainingLoad({
        workouts: [],
        runs: daysAgo.map(run),
        todayKey: TODAY,
      }).status !== "insufficient";
    expect(hasTrainingLoad(daysAgo.map(key), TODAY)).toBe(drawn);
  });
});
