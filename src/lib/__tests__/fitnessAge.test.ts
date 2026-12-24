/**
 * Whether the fitness a race is paced from was measured before a break (F3).
 */
import { describe, expect, it } from "vitest";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import { breakBeforeRace, pacedFromBeforeBreak } from "../fitnessAge";

const TODAY = "2027-03-01";
const ago = (days: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), -days));
/** Days run, as days before today: every third day over each stretch. */
const ran = (...stretches: [from: number, to: number][]) =>
  stretches.flatMap(([from, to]) => {
    const days: string[] = [];
    for (let day = from; day >= to; day -= 3) days.push(ago(day));
    return [...days, ago(to)];
  });
const measured = (days: number) => ({
  vdot: 45,
  benchmark: null,
  updatedAt: `${ago(days)}T09:00:00`,
});

describe("breakBeforeRace", () => {
  it("counts two weeks off that ended in the last seven", () => {
    expect(breakBeforeRace(ran([90, 44], [30, 1]), TODAY)).toEqual({
      lastDay: ago(44),
      backDay: ago(30),
    });
    expect(breakBeforeRace(ran([120, 80], [66, 1]), TODAY)).toBeNull();
    expect(breakBeforeRace(ran([90, 43], [30, 1]), TODAY)).toBeNull();
  });

  it("counts three weeks off that ended in the last sixteen", () => {
    expect(breakBeforeRace(ran([160, 121], [100, 1]), TODAY)?.backDay).toBe(
      ago(100)
    );
    expect(breakBeforeRace(ran([170, 141], [118, 1]), TODAY)).toBeNull();
  });

  it("counts one still on", () => {
    expect(breakBeforeRace(ran([90, 15]), TODAY)).toEqual({
      lastDay: ago(15),
      backDay: null,
    });
    expect(breakBeforeRace(ran([90, 8]), TODAY)).toBeNull();
    expect(breakBeforeRace([], TODAY)).toBeNull();
  });
});

describe("pacedFromBeforeBreak", () => {
  const back = ran([120, 54], [30, 1]);

  it("holds while nothing has been measured since the return", () => {
    expect(pacedFromBeforeBreak(back, TODAY, measured(70))).toBe(true);
    expect(pacedFromBeforeBreak(back, TODAY, measured(12))).toBe(false);
  });

  it("goes by the run the paces came from, not the day they were taken", () => {
    expect(
      pacedFromBeforeBreak(back, TODAY, {
        ...measured(12),
        sourceRunAt: `${ago(70)}T09:00:00`,
      })
    ).toBe(true);
  });

  it("does not hold for someone who has kept running", () => {
    expect(pacedFromBeforeBreak(ran([120, 1]), TODAY, measured(110))).toBe(
      false
    );
  });

  it("holds while the break is on, whenever the paces were set", () => {
    expect(pacedFromBeforeBreak(ran([120, 22]), TODAY, measured(2))).toBe(true);
  });
});
