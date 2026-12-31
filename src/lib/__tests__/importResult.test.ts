import { describe, expect, it } from "vitest";
import { group } from "@/test/localeGrouping";
import {
  importMessage,
  MEALS,
  nothingFound,
  restoreMessage,
  WEIGH_INS,
  WORKOUTS,
} from "../importResult";

const counts = (over: Partial<Parameters<typeof importMessage>[1]>) => ({
  importedCount: 42,
  newCount: 42,
  alreadyHere: 0,
  ...over,
});

describe("what an import says when it ends", () => {
  it("names how many came in", () => {
    expect(importMessage(WORKOUTS, counts({}))).toEqual({
      title: "Imported 42 workouts",
    });
    expect(
      importMessage(MEALS, counts({ importedCount: 1, newCount: 1 }))
    ).toEqual({ title: "Imported 1 meal" });
  });

  it("says when the file held more than it took, and how to get the rest", () => {
    expect(
      importMessage(WORKOUTS, counts({ importedCount: 500, newCount: 1240 }))
    ).toEqual({
      title: `Imported the latest 500 of ${group(1240)} workouts`,
      description: "Import the file again for the rest.",
    });
  });

  it("says what was left alone because it is here", () => {
    expect(importMessage(MEALS, counts({ alreadyHere: 30 }))).toEqual({
      title: "Imported 42 meals",
      description: "30 were already here.",
    });
    expect(
      importMessage(
        MEALS,
        counts({ importedCount: 0, newCount: 0, alreadyHere: 1204 })
      )
    ).toEqual({ title: `All ${group(1204)} meals are already here` });
    expect(
      importMessage(
        WORKOUTS,
        counts({ importedCount: 0, newCount: 0, alreadyHere: 1 })
      )
    ).toEqual({ title: "That workout is already here" });
  });

  it("never says the file is here where some of it was not kept", () => {
    const none = { importedCount: 0, newCount: 0 };
    expect(importMessage(WEIGH_INS, counts({ ...none, different: 2 }))).toEqual(
      {
        title: "No new weigh-ins to add",
        description:
          "2 days already had a different weigh-in, so they stayed as they were.",
      }
    );
    expect(
      importMessage(
        WEIGH_INS,
        counts({ ...none, alreadyHere: 30, different: 1 })
      )
    ).toEqual({
      title: "No new weigh-ins to add",
      description:
        "30 were already here. 1 day already had a different weigh-in, so it stayed as it was.",
    });
    expect(
      importMessage(WEIGH_INS, counts({ alreadyHere: 1, different: 1 }))
        .description
    ).toBe(
      "1 was already here. 1 day already had a different weigh-in, so it stayed as it was."
    );
    expect(importMessage(WORKOUTS, counts({ ...none, different: 1 }))).toEqual({
      title: "No new workouts to add",
      description:
        "1 exercise already had different sets that day, so it stayed as it was.",
    });
  });

  it("says why a file gave nothing, where its dates are why", () => {
    const said = (rows: Parameters<typeof nothingFound>[1]) =>
      nothingFound("No valid weigh-ins were found in this CSV file.", rows);
    expect(said({ futureRows: 0, unreadRows: 0 })).toBe(
      "No valid weigh-ins were found in this CSV file."
    );
    expect(said({ futureRows: 1, unreadRows: 3 })).toBe(
      "No valid weigh-ins were found in this CSV file. 1 row had a date in the future, so it was left out. 3 rows had a date we couldn’t read, so they were left out."
    );
  });

  it("says which rows it could not take, and why", () => {
    expect(
      importMessage(WEIGH_INS, counts({ futureRows: 1, unreadRows: 3 }))
        .description
    ).toBe(
      "1 row had a date in the future, so it was left out. 3 rows had a date we couldn’t read, so they were left out."
    );
  });

  it("shows how the dates came out where the phone’s region decided them", () => {
    expect(
      importMessage(
        WEIGH_INS,
        counts({ readAs: { from: "2026-04-03", to: "2026-06-12" } })
      ).description
    ).toBe("The dates were read as 3 Apr 2026 to 12 Jun 2026.");
  });
});

describe("what a restore says when it ends", () => {
  it.each([
    [
      { restored: 42, alreadyHere: 0, unread: 0 },
      { title: "Restored 42 records from your backup" },
    ],
    [
      { restored: 1, alreadyHere: 1204, unread: 0 },
      {
        title: "Restored 1 record from your backup",
        description: `${group(1204)} were already here.`,
      },
    ],
    [
      { restored: 0, alreadyHere: 42, unread: 0 },
      { title: "Everything in that backup is already here" },
    ],
    [
      { restored: 0, alreadyHere: 42, unread: 2 },
      {
        title: "Nothing new in that backup",
        description:
          "42 were already here. 2 records couldn’t be read, so they were left out.",
      },
    ],
  ])("%j", (counted, said) => {
    expect(restoreMessage(counted)).toEqual(said);
  });

  it("never says all of a backup is here when its measurements were left out", () => {
    expect(
      restoreMessage({ restored: 0, alreadyHere: 3, unread: 0, notAgreed: 2 })
    ).toEqual({
      title: "Nothing was added",
      description: "3 were already here. Your tape measurements were left out.",
    });
  });
});
