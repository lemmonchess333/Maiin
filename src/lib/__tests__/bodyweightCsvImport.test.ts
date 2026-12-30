import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import {
  readDoc,
  resetFirestore,
  seedFirestore,
  writeLog,
} from "@/test/firestoreHarness";
import { localDateString } from "@/lib/dateHelpers";
import { exportBodyweightCSV } from "@/lib/export";
import { UnclearDateOrderError } from "@/lib/importResult";
import {
  BodyweightCsvImportError,
  importBodyweightCsv,
  parseBodyweightCsv,
} from "@/lib/bodyweightCsvImport";

const TODAY = "2026-10-25";

beforeEach(() => {
  resetFirestore();
});

describe("parseBodyweightCsv", () => {
  it("round-trips Tropos exportBodyweightCSV output", () => {
    const csv = [
      "Date,Weight (kg)",
      "2026-10-20,76.4",
      "2026-10-22,76.1",
      "2026-10-24,75.9",
    ].join("\n");

    const parsed = parseBodyweightCsv(csv, { todayKey: TODAY });
    expect(parsed.earliestDate).toBe("2026-10-20");
    expect(parsed.latestDate).toBe("2026-10-24");
    expect(parsed.entries.map((e) => [e.date, e.weightKg])).toEqual([
      ["2026-10-20", 76.4],
      ["2026-10-22", 76.1],
      ["2026-10-24", 75.9],
    ]);
  });

  it("parses Happy Scale CSV in lbs, ignores moving_average column, and collapses same-day duplicates to latest reading", () => {
    const csv = [
      "date,weight,moving_average,notes",
      "10/18/2026 07:00,170.0,170.4,morning",
      "10/18/2026 20:15,171.2,170.5,evening",
      "10/19/2026 07:10,169.5,170.2,",
    ].join("\n");

    const parsed = parseBodyweightCsv(csv, {
      defaultWeightUnit: "lbs",
      todayKey: TODAY,
    });
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].date).toBe("2026-10-18");
    // Latest reading on 2026-10-18 wins (171.2 lb -> 77.66 kg)
    expect(parsed.entries[0].weightKg).toBeCloseTo(77.66, 2);
    expect(parsed.entries[1].date).toBe("2026-10-19");
    expect(parsed.entries[1].weightKg).toBeCloseTo(76.88, 2);
  });

  it("parses Renpho CSV with month-name AM/PM timestamps, inline units, and ignores fat/muscle columns", () => {
    const csv = [
      "\uFEFFTime of Measurement,Weight(lb),Body Fat(%),Muscle Mass(lb)",
      '"Oct 12, 2026 7:15:00 AM","165.4 lb",16.2,130.1',
      '"Oct 13, 2026 7:05:00 AM","11 st 10 lb",16.0,130.2',
    ].join("\r\n");

    const parsed = parseBodyweightCsv(csv, { todayKey: TODAY });
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0].date).toBe("2026-10-12");
    expect(parsed.entries[0].weightKg).toBeCloseTo(75.02, 2);
    expect(parsed.entries[1].date).toBe("2026-10-13");
    // 11 st 10 lb = 164 lb -> 74.39 kg
    expect(parsed.entries[1].weightKg).toBeCloseTo(74.39, 2);
  });

  it("parses semicolon-delimited Withings CSV with European decimal commas and filters out-of-range / future rows", () => {
    const csv = [
      "Date;Weight (kg);Fat mass (kg)",
      "2026-10-15 07:30:00;74,8;11,2",
      "2026-10-16 07:30:00;5,0;1,0",
      "2026-11-01 07:30:00;74,5;11,1",
    ].join("\n");

    const parsed = parseBodyweightCsv(csv, { todayKey: TODAY });
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].date).toBe("2026-10-15");
    expect(parsed.entries[0].weightKg).toBe(74.8);
  });

  it("throws typed BodyweightCsvImportError for empty or unrecognized CSVs", () => {
    expect(() => parseBodyweightCsv("Date,Weight (kg)\n")).toThrowError(
      BodyweightCsvImportError
    );
    try {
      parseBodyweightCsv("Name,Calories\nOats,350");
    } catch (err) {
      expect(err).toBeInstanceOf(BodyweightCsvImportError);
      expect((err as BodyweightCsvImportError).code).toBe(
        "CSV_UNRECOGNIZED_FORMAT"
      );
    }
  });
});

describe("dates written as three numbers", () => {
  /** 1 to 12 April 2025 as a UK app writes them: every one of them is also a
   *  date in the US, in a different month. */
  const ukApril = [
    "Date,Weight (kg)",
    ...Array.from(
      { length: 12 },
      (_, i) => `${String(i + 1).padStart(2, "0")}/04/2025,${80 - i / 10}`
    ),
  ];
  const aprilDays = Array.from(
    { length: 12 },
    (_, i) => `2025-04-${String(i + 1).padStart(2, "0")}`
  );
  const days = (csv: string[], options = {}) =>
    parseBodyweightCsv(csv.join("\n"), {
      todayKey: TODAY,
      region: null,
      ...options,
    }).entries.map((entry) => entry.date);

  it("keeps April in April where a later row settles which number is the day", () => {
    expect(days([...ukApril, "13/04/2025,78.7"])).toEqual([
      ...aprilDays,
      "2025-04-13",
    ]);
  });

  it("reads them as the phone’s region writes them where the file can’t say", () => {
    expect(days(ukApril, { region: "GB" })).toEqual(aprilDays);
    expect(days(ukApril, { region: "US" })[1]).toBe("2025-02-04");
  });

  it("asks where neither can say, and takes the answer", () => {
    expect(() => days(ukApril)).toThrowError(UnclearDateOrderError);
    expect(days(ukApril, { dateOrder: "dmy" })).toEqual(aprilDays);
  });
});

describe("importBodyweightCsv", () => {
  const LOGS = "users/user-1/bodyweightLogs";
  const run = (rows: string[]) =>
    importBodyweightCsv("user-1", ["Date,Weight (kg)", ...rows].join("\n"), {
      todayKey: TODAY,
    });

  it("saves each weigh-in under its day", async () => {
    expect(await run(["2026-10-10,77.2", "2026-10-12,76.8"])).toEqual({
      importedCount: 2,
      newCount: 2,
      alreadyHere: 0,
      different: 0,
      futureRows: 0,
      unreadRows: 0,
      earliestDate: "2026-10-10",
      latestDate: "2026-10-12",
    });
    expect(readDoc(`${LOGS}/2026-10-10`)).toMatchObject({
      date: "2026-10-10",
      weight: 77.2,
      source: "import",
    });
  });

  it("leaves a weigh-in the person logged as it was", async () => {
    seedFirestore({
      [`${LOGS}/2026-10-10`]: {
        date: "2026-10-10",
        weight: 76,
        source: "manual",
      },
    });
    expect(await run(["2026-10-10,81", "2026-10-12,76.8"])).toMatchObject({
      importedCount: 1,
      alreadyHere: 0,
      different: 1,
    });
    expect(readDoc(`${LOGS}/2026-10-10`)).toEqual({
      date: "2026-10-10",
      weight: 76,
      source: "manual",
    });
  });

  it("tells a weigh-in it kept as it was from one that is here", async () => {
    seedFirestore({
      [`${LOGS}/2026-10-10`]: { date: "2026-10-10", weight: 80 },
      // 176.4 lb, as someone who weighs in pounds logged it.
      [`${LOGS}/2026-10-11`]: { date: "2026-10-11", weight: 80.0136 },
    });
    // The file's own weights were not kept, and the message must say so.
    expect(await run(["2026-10-10,91", "2026-10-11,92"])).toMatchObject({
      importedCount: 0,
      alreadyHere: 0,
      different: 2,
    });
    // The same weights, rounded to a tenth.
    expect(await run(["2026-10-10,80", "2026-10-11,80"])).toMatchObject({
      importedCount: 0,
      alreadyHere: 2,
      different: 0,
    });
    expect(writeLog()).toEqual([]);
  });

  it("puts right a weight an earlier import brought in", async () => {
    await run(["2026-10-10,81", "2026-10-11,80"]);
    expect(await run(["2026-10-10,77.2", "2026-10-11,80"])).toMatchObject({
      importedCount: 1,
      alreadyHere: 1,
    });
    expect(readDoc(`${LOGS}/2026-10-10`)).toMatchObject({ weight: 77.2 });
  });

  it("changes nothing with the file Tropos exported", async () => {
    seedFirestore({
      [`${LOGS}/2026-10-10`]: { date: "2026-10-10", weight: 76.25 },
      [`${LOGS}/2026-10-11`]: { date: "2026-10-11", weight: 76.1 },
    });
    const file = await exportBodyweightCSV("user-1");
    expect(
      await importBodyweightCsv("user-1", file, { todayKey: TODAY })
    ).toMatchObject({ importedCount: 0, alreadyHere: 2 });
    expect(writeLog()).toEqual([]);
  });

  it("says how many rows it could not take", async () => {
    expect(
      await run(["2026-10-10,77.2", "2026-11-30,77", "sometime,77"])
    ).toMatchObject({ importedCount: 1, futureRows: 1, unreadRows: 1 });
  });

  it("names the dates where they are all that is wrong with a file", async () => {
    await expect(run(["2031-04-13,77"])).rejects.toThrow(
      "No valid weigh-ins were found in this CSV file. 1 row had a date in the future, so it was left out."
    );
    await expect(run(["12 ene 2026,77", "13 ene 2026,77"])).rejects.toThrow(
      "No valid weigh-ins were found in this CSV file. 2 rows had a date we couldn’t read, so they were left out."
    );
  });

  it("keeps the newest of more days than it takes, and counts the rest", async () => {
    const day = new Date(2021, 0, 1);
    const rows = Array.from({ length: 1600 }, () => {
      const row = `${localDateString(day)},80`;
      day.setDate(day.getDate() + 1);
      return row;
    });
    const result = await run(rows);
    expect(result).toMatchObject({
      importedCount: 1500,
      newCount: 1600,
      latestDate: rows[1599].slice(0, 10),
    });
    expect(readDoc(`${LOGS}/2021-01-01`)).toBeUndefined();
  });
});
