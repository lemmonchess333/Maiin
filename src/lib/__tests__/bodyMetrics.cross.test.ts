/**
 * Onboarding's answers survive the server's sanitizer.
 *
 * `completeOnboarding` saves the profile through
 * `functions/profileSanitizer.js`, which DROPS a value it does not accept,
 * silently. Two answers fell through that gap. Onboarding took a height of
 * 100–250 cm against the sanitizer's 120–230, and a dropped height failed
 * the save as a missing field, shown as "Check your connection". And
 * "Prefer not to say" went as "unspecified", which the sanitizer's gender
 * list did not have, so the answer vanished.
 *
 * Each bound is checked from both sides: the bound survives, the step past
 * it is dropped. A bound moved on either side alone fails here.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGE_YEARS,
  HEIGHT_CM,
  WEIGHT_KG,
  heightRangeInFeet,
  parseAgeYears,
} from "../bodyMetrics";
import { DRAFT_GENDERS } from "../onboardingDraft";
import { birthYearProblem } from "../age";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const { sanitizeProfileData, cleanBirthYear, ...server } = require(
  resolve(here, "../../../functions/profileSanitizer.js")
) as {
  sanitizeProfileData: (
    input: Record<string, unknown>
  ) => Record<string, unknown>;
  cleanBirthYear: (value: unknown, now: Date) => number | undefined;
  AGE_YEARS: { min: number; max: number };
};

const kept = (field: string, value: unknown) =>
  sanitizeProfileData({ [field]: value })[field];

describe("onboarding's body metrics are the server's", () => {
  it.each([
    ["heightCm", HEIGHT_CM],
    ["weightKg", WEIGHT_KG],
  ] as const)(
    "%s: both bounds survive, a step past either is dropped",
    (field, range) => {
      expect(kept(field, range.min)).toBe(range.min);
      expect(kept(field, range.max)).toBe(range.max);
      expect(kept(field, range.min - 0.1)).toBeUndefined();
      expect(kept(field, range.max + 0.1)).toBeUndefined();
    }
  );

  it("states the height range in feet inside the centimetre bounds", () => {
    // 4 ft is 121.9 cm and 7 ft 6 in is 228.6 cm; one inch further either
    // way (3 ft 11 in, 7 ft 7 in) is outside 120-230.
    expect(heightRangeInFeet()).toBe("4 ft to 7 ft 6 in");
  });
});

/* Settings' age field, kept for an account set up before the year of
   birth, takes whole years in the server's ages (`AGE_YEARS`, pinned
   below). Setup sends no `age`, so the sanitizer keeps none: it drops one
   as it drops any field outside its list. */
describe("the age Settings takes is in the server's ages", () => {
  it("is not a field the setup and plan callables keep", () => {
    expect(kept("age", 30)).toBeUndefined();
    expect(kept("ageRange", "25-34")).toBeUndefined();
  });

  it.each([
    ["30", 30],
    [" 18 ", 18],
    ["120", 120],
  ])("parses %j as %i", (text, years) => {
    expect(parseAgeYears(text)).toBe(years);
  });

  it.each(["", "17", "121", "0", "-5", "30.5", "3e1", "abc"])(
    "refuses %j",
    (text) => {
      expect(parseAgeYears(text)).toBeNull();
    }
  );
});

describe("onboarding's gender answers are the server's", () => {
  it.each(DRAFT_GENDERS)("%s survives", (gender) => {
    expect(kept("gender", gender)).toBe(gender);
  });
});

/* App1 (grill Q57): setup and Settings hold a year of birth to this year
   less 120 up to this year less 18, on the person's own year
   (src/lib/age.ts). The sanitizer and the rules check it on the server's,
   in UTC, so on 31 December and 1 January they also take the year a person
   in another time zone is in; every other day the three agree exactly. */
describe("a year of birth the app takes is one the server keeps", () => {
  const years = Array.from({ length: 160 }, (_, i) => 1890 + i);
  const taken = (keeps: (year: number) => boolean) => years.filter(keeps);
  const app = (today: string) =>
    taken((year) => birthYearProblem(year, today) === null);
  const sanitizer = (now: Date) =>
    taken((year) => cleanBirthYear(year, now) === year);

  /* firestore.rules' birthYearValid(), its own words run as JavaScript. */
  const rule = readFileSync(resolve(here, "../../../firestore.rules"), "utf8")
    .match(/function birthYearValid\(\) \{([\s\S]*?)\n {4}\}/)![1]
    .replace("v is int", "Number.isInteger(v)");
  const run = new Function("request", rule) as (request: unknown) => boolean;
  const rules = (now: Date) =>
    taken((birthYear) =>
      run({
        resource: { data: { birthYear } },
        time: {
          year: () => now.getUTCFullYear(),
          month: () => now.getUTCMonth() + 1,
          day: () => now.getUTCDate(),
        },
      })
    );

  it("holds the same ages", () => {
    expect(server.AGE_YEARS).toEqual(AGE_YEARS);
  });

  it("is the same on every day of the year but two", () => {
    const day = new Date("2026-01-01T12:00:00Z");
    const differs: string[] = [];
    while (day.getUTCFullYear() === 2026) {
      const today = day.toISOString().slice(0, 10);
      const held = app(today).join();
      expect(rules(day).join(), today).toBe(sanitizer(day).join());
      if (sanitizer(day).join() !== held) differs.push(today);
      day.setUTCDate(day.getUTCDate() + 1);
    }
    expect(differs).toEqual(["2026-01-01", "2026-12-31"]);
  });

  it.each([
    // Auckland is in 2027 while UTC is still in 2026.
    ["2027-01-01", "2026-12-31T23:30:00Z"],
    ["2026-12-31", "2026-12-31T23:30:00Z"],
    // Honolulu is still in 2026 while UTC is in 2027.
    ["2026-12-31", "2027-01-01T00:30:00Z"],
    ["2027-01-01", "2027-01-01T00:30:00Z"],
  ])("takes what the app does on a person's %s at %s", (today, instant) => {
    const now = new Date(instant);
    expect(sanitizer(now)).toEqual(expect.arrayContaining(app(today)));
    expect(rules(now)).toEqual(sanitizer(now));
  });

  it("is wider by the one year each of those days needs, and no more", () => {
    const extra = (instant: string, today: string) =>
      sanitizer(new Date(instant)).filter((year) => !app(today).includes(year));
    expect(extra("2026-12-31T12:00:00Z", "2026-12-31")).toEqual([2009]);
    expect(extra("2027-01-01T12:00:00Z", "2027-01-01")).toEqual([1906]);
  });
});
