/**
 * The one rule the weight and food imports read a file's dates by.
 *
 * A UK weight file, 01/04/2026 to 20/04/2026, came in as 4 January, 4
 * February and so on up to 4 December for its first twelve rows, each over
 * whatever that day already held.
 */
import { describe, expect, it } from "vitest";
import {
  dateOrderForRegion,
  importDateReader,
  type ImportDateOptions,
} from "../importDates";
import { UnclearDateOrderError } from "../importResult";

const TODAY = "2026-10-20";

function days(cells: string[], options: ImportDateOptions = {}) {
  const reader = importDateReader(cells, {
    todayKey: TODAY,
    region: null,
    ...options,
  });
  return {
    from: reader.orderFrom,
    days: cells.map((cell) => reader.read(cell)?.date ?? null),
  };
}

describe("a file that says which way round its dates are", () => {
  it("reads a UK month whole, its first twelve days with it", () => {
    const april = Array.from(
      { length: 20 },
      (_, i) => `${String(i + 1).padStart(2, "0")}/04/2026`
    );
    // A US phone, to show that the file wins over it.
    expect(days(april, { region: "US" })).toEqual({
      from: "file",
      days: april.map((cell) => `2026-04-${cell.slice(0, 2)}`),
    });
  });

  it("reads a US file month first on a UK phone", () => {
    expect(days(["10/11/2026", "10/18/2026"], { region: "GB" })).toEqual({
      from: "file",
      days: ["2026-10-11", "2026-10-18"],
    });
  });

  it("rules out the reading that lands in the future", () => {
    // Day first, the last one is 1 December, six weeks away.
    expect(days(["05/09/2026", "01/12/2026"])).toEqual({
      from: "file",
      days: ["2026-05-09", "2026-01-12"],
    });
    expect(days(["05/09/2026", "12/01/2026"])).toEqual({
      from: "file",
      days: ["2026-09-05", "2026-01-12"],
    });
  });

  it("does not take a meal planned for next week as the wrong reading", () => {
    // 21 October, a day ahead, month first; day first it is no date at all.
    expect(days(["10/21/2026", "10/09/2026"]).days).toEqual([
      "2026-10-21",
      "2026-10-09",
    ]);
    // Day first and a week ahead on 2 November: 9 November, not 11 September.
    expect(
      days(["09/11/2026"], { todayKey: "2026-11-02", region: "GB" })
    ).toEqual({ from: "region", days: ["2026-11-09"] });
  });

  it("reads a dotted date day first, wherever the phone is", () => {
    expect(days(["03.04.2026"], { region: "US" })).toEqual({
      from: null,
      days: ["2026-04-03"],
    });
  });

  it("needs no order for named months, year-first dates and the same number twice", () => {
    expect(
      days([
        "2026-04-03",
        "2026/4/3",
        "Apr 3, 2026",
        "3 April 2026",
        "03-Apr-26",
        "Sept 3, 2025",
      ])
    ).toEqual({
      from: null,
      days: [
        "2026-04-03",
        "2026-04-03",
        "2026-04-03",
        "2026-04-03",
        "2026-04-03",
        "2025-09-03",
      ],
    });
    expect(days(["05/05/2026"]).days).toEqual(["2026-05-05"]);
  });
});

describe("a file that does not say", () => {
  const cells = ["03/04/2026", "04/04/2026"];

  it("goes by the phone's region", () => {
    expect(days(cells, { region: "GB" })).toEqual({
      from: "region",
      days: ["2026-04-03", "2026-04-04"],
    });
    expect(days(cells, { region: "US" })).toEqual({
      from: "region",
      days: ["2026-03-04", "2026-04-04"],
    });
  });

  it("asks where the phone names no region, with a date and its two readings", () => {
    try {
      days(["04/04/2026", "03/04/2026 07:15", "01/02/2026"]);
      expect.unreachable("it should ask");
    } catch (err) {
      expect(err).toBeInstanceOf(UnclearDateOrderError);
      expect(err).toMatchObject({
        written: "03/04/2026",
        readings: { dmy: "2026-04-03", mdy: "2026-03-04" },
      });
    }
  });

  it("asks in Canada, where both are written", () => {
    expect(dateOrderForRegion("CA")).toBeNull();
    expect(dateOrderForRegion("PH")).toBe("mdy");
    expect(dateOrderForRegion("PR")).toBe("mdy");
    expect(dateOrderForRegion("IN")).toBe("dmy");
    expect(() => days(cells, { region: "CA" })).toThrow(UnclearDateOrderError);
  });

  it("goes by the person's answer once they have given it", () => {
    expect(days(cells, { dateOrder: "mdy", region: "GB" })).toEqual({
      from: "person",
      days: ["2026-03-04", "2026-04-04"],
    });
  });

  it("goes by the region for a file written both ways, but never against the calendar", () => {
    expect(
      days(["25/04/2026", "04/26/2026", "03/04/2026"], { region: "GB" })
    ).toEqual({
      from: "region",
      days: ["2026-04-25", "2026-04-26", "2026-04-03"],
    });
  });
});

describe("one cell", () => {
  const read = (cell: string) =>
    importDateReader([cell], { todayKey: TODAY, region: "GB" }).read(cell);

  it("keeps the time, twelve-hour or not, and takes noon without one", () => {
    const at = (cell: string) => new Date(read(cell)!.ms);
    expect(at("Oct 12, 2026 7:15:00 PM").getHours()).toBe(19);
    expect(at("12/10/2026 12:05 am").getHours()).toBe(0);
    expect(at("2026-10-12T07:15:30").getMinutes()).toBe(15);
    expect(at("12/10/2026").getHours()).toBe(12);
  });

  it("puts a moment with a zone on this phone's day, and a date written as midnight UTC on its own", () => {
    const moment = "2026-10-12T12:00:00Z";
    expect(read(moment)!.ms).toBe(Date.parse(moment));
    expect(read("2026-10-12T00:00:00.000Z")!.date).toBe("2026-10-12");
  });

  it("reads nothing into what is not a date", () => {
    for (const cell of ["", "Total", "31/02/2026", "13/13/2026", "2026"])
      expect(read(cell)).toBeNull();
  });
});
