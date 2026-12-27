/**
 * What the streak's count stands against (DS5 rule 46): the longest
 * streak, and the next tier above the current one with how far off it is.
 */
import { describe, expect, it } from "vitest";
import { STREAK_TIERS, nextBadgeLine, streakStanding } from "../streakStanding";

const none = new Set<string>();

describe("the streak's tiers", () => {
  it("are the streak badges from 3 days to 365, shortest first, without First log", () => {
    expect(STREAK_TIERS.map((t) => t.threshold)).toEqual([
      3, 7, 14, 30, 60, 100, 365,
    ]);
    expect(STREAK_TIERS.map((t) => t.id)).not.toContain("first_step");
  });
});

describe("streakStanding", () => {
  it("names the next tier above the current streak and the days to it", () => {
    const s = streakStanding(12, 21, none);
    expect(s.next?.badge.id).toBe("two_week");
    expect(s.next?.days).toBe(14);
    expect(s.next?.toGo).toBe(2);
  });

  it("at a tier's own length, points at the one after it", () => {
    expect(streakStanding(2, 2, none).next).toMatchObject({ days: 3, toGo: 1 });
    expect(streakStanding(3, 3, none).next).toMatchObject({ days: 7, toGo: 4 });
    expect(streakStanding(364, 364, none).next).toMatchObject({
      days: 365,
      toGo: 1,
    });
  });

  it("has no next tier from 365 days on", () => {
    expect(streakStanding(365, 365, none).next).toBeNull();
    expect(streakStanding(400, 400, none).next).toBeNull();
  });

  it("targets the next unearned tier ahead of the current streak, falling back only when all higher tiers are held", () => {
    const held = new Set(["three_day", "week_warrior", "two_week"]);
    const s = streakStanding(5, 40, held);
    expect(s.next).toMatchObject({ days: 30, toGo: 25, earned: false });
    expect(streakStanding(5, 40, none).next).toMatchObject({
      days: 7,
      toGo: 2,
      earned: false,
    });
    const allHeld = new Set(STREAK_TIERS.map((t) => t.id));
    expect(streakStanding(5, 400, allHeld).next).toMatchObject({
      days: 7,
      toGo: 2,
      earned: true,
    });
  });

  it("keeps the longest at least as long as the current streak", () => {
    expect(streakStanding(12, 21, none)).toMatchObject({
      longest: 21,
      isLongest: false,
    });
    expect(streakStanding(12, 12, none)).toMatchObject({
      longest: 12,
      isLongest: true,
    });
    // A stored longest that lags the live count is the live count.
    expect(streakStanding(12, 9, none)).toMatchObject({
      longest: 12,
      isLongest: true,
    });
  });

  it("reads nonsense as no days, and no streak as not the longest", () => {
    expect(streakStanding(Number.NaN, undefined, none)).toMatchObject({
      longest: 0,
      isLongest: false,
      next: { days: 3, toGo: 3 },
    });
    expect(streakStanding(0, 30, none)).toMatchObject({
      longest: 30,
      isLongest: false,
    });
  });
});

describe("the line under See your badges", () => {
  const line = (current: number, held: string[] = []) =>
    nextBadgeLine(streakStanding(current, current, new Set(held)), current)
      // The hyphen in "14-day" does not break.
      ?.replace("\u2011", "-");

  it("names the badge ahead by its length and the days to it", () => {
    expect(line(12)).toBe("2 days to a 14-day streak");
    expect(line(13)).toBe("1 day to a 14-day streak");
    expect(line(2)).toBe("1 day to a 3-day streak");
  });

  it("skips a badge already held for the next one that is not", () => {
    expect(line(1, ["three_day"])).toBe("6 days to a 7-day streak");
  });

  it("falls back to the next length, and says it is held, only when every longer one is", () => {
    expect(
      line(
        5,
        STREAK_TIERS.map((t) => t.id)
      )
    ).toBe("2 days to a 7-day streak, earned before");
  });

  it("with no streak, is the badge ahead and nothing said twice", () => {
    expect(line(0)).toBe("First one at 3 days");
    expect(line(0, ["three_day"])).toBe("Next one at 7 days");
  });

  it("past the last, names its badge, held or not", () => {
    expect(line(400, ["year_long"])).toBe("Year of Tropos, earned");
    // The server's award not read yet: no claim either way.
    expect(line(365)).toBe("Year of Tropos");
  });
});
