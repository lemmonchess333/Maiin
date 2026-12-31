/**
 * What must hold for any file of real dates, whichever way it writes them:
 * when the file settles the order it settles it rightly, so no weigh-in or
 * meal lands on another day; when it cannot, it asks rather than guesses.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { importDateReader } from "../importDates";
import { UnclearDateOrderError, type DateOrder } from "../importResult";
import { addLocalDays, localDateString } from "../dateHelpers";

const TODAY = new Date(2026, 9, 20, 12);
const todayKey = localDateString(TODAY);

/** A day in the last three years, or planned up to a week ahead. */
const day = fc
  .integer({ min: -7, max: 3 * 365 })
  .map((ago) => localDateString(addLocalDays(TODAY, -ago)));
const order = fc.constantFrom<DateOrder>("dmy", "mdy");

function write(key: string, as: DateOrder, separator: string): string {
  const [year, month, date] = key.split("-");
  return (as === "dmy" ? [date, month, year] : [month, date, year]).join(
    separator
  );
}

describe("the order of a file's dates", () => {
  it("is never settled wrongly by the file", () => {
    assertProperty(
      fc.property(
        fc.array(day, { minLength: 1, maxLength: 12 }),
        order,
        fc.constantFrom("/", "-"),
        (keys, as, separator) => {
          const cells = keys.map((key) => write(key, as, separator));
          let reader;
          try {
            reader = importDateReader(cells, { todayKey, region: null });
          } catch (err) {
            expect(err).toBeInstanceOf(UnclearDateOrderError);
            const { readings } = err as UnclearDateOrderError;
            expect(readings.dmy).not.toBe(readings.mdy);
            // The person's answer then reads every row rightly.
            reader = importDateReader(cells, { todayKey, dateOrder: as });
          }
          expect(cells.map((cell) => reader.read(cell)?.date)).toEqual(keys);
        }
      )
    );
  });
});
