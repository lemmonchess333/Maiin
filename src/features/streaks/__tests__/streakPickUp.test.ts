import { beforeEach, describe, expect, it } from "vitest";
import { keepStreakNote, streakMayNeedToday } from "../streakNote";
import { pickUpDaysOff, streakPickUp } from "../useStreaks";

describe("streakPickUp", () => {
  it("offers what a log today would do: the days before, and the new count", () => {
    expect(streakPickUp(0, { before: 3, after: 5 })).toEqual({
      was: 3,
      will: 5,
    });
  });

  it.each([
    ["a live streak", 2, { before: 2, after: 3 }],
    ["no streak before it", 0, { before: 0, after: 1 }],
    [
      "a covered day already spent: today starts a new one",
      0,
      { before: 9, after: 1 },
    ],
    ["a streak not read", 0, null],
  ])("says nothing for %s", (_, live, withToday) => {
    expect(streakPickUp(live, withToday)).toBeNull();
  });
});

describe("pickUpDaysOff", () => {
  /* Logged 4 to 6 and 8 to 9 January, with a planned rest on the 7th;
     nothing on the 10th, asked on the 11th. */
  const logged = new Set([4, 5, 6, 8, 9].map((d) => `2027-01-0${d}`));
  const now = new Date(2027, 0, 11, 8);

  it("keeps the days off the streak had, and not yesterday", () => {
    expect(pickUpDaysOff(logged, null, now, new Set(["2027-01-07"]))).toEqual({
      restDates: ["2027-01-07"],
      bridgedDates: [],
      heldDates: [],
    });
  });

  it("has none where there were none", () => {
    expect(
      pickUpDaysOff(new Set(["2027-01-08", "2027-01-09"]), null, now)
    ).toEqual({ restDates: [], bridgedDates: [], heldDates: [] });
  });

  it("keeps the pause after the last log when yesterday was missed", () => {
    expect(
      pickUpDaysOff(
        new Set(["2027-01-06"]),
        null,
        now,
        new Set(["2027-01-07"]),
        new Set(["2027-01-08", "2027-01-09"])
      )
    ).toEqual({
      restDates: ["2027-01-07"],
      heldDates: ["2027-01-09", "2027-01-08"],
      bridgedDates: [],
    });
  });
});

describe("the streak's note on this phone", () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ["2027-01-06", false],
    ["2027-01-07", false],
    ["2027-01-08", true],
    ["2027-01-10", true],
    ["2027-01-11", false],
  ])("kept through 6 January, asked on %s: %s", (today, expected) => {
    keepStreakNote("u1", "2027-01-06");
    expect(streakMayNeedToday("u1", today)).toBe(expected);
  });

  it("is one account's, and is nothing until it is written", () => {
    expect(streakMayNeedToday("u1", "2027-01-08")).toBe(false);
    keepStreakNote("u1", "2027-01-06");
    expect(streakMayNeedToday("u2", "2027-01-08")).toBe(false);
  });

  it("ignores a note it cannot read", () => {
    keepStreakNote("u1", "soon");
    expect(streakMayNeedToday("u1", "2027-01-08")).toBe(false);
  });
});
