/**
 * What the site says against what the app says: the phone-only claims
 * against the backlog's ticks, and the fixed sentences against the app's own
 * words.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BACKLOG_HEADING,
  PROVEN,
  shows,
  type PhoneClaim,
} from "@/website/claims";
import * as copy from "@/website/copy";

const root = resolve(import.meta.dirname, "../../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const backlog = read("docs/qa/pre-launch-backlog.md");

/** A section of the backlog, from its heading to the next one. */
function section(heading: string): string | null {
  const lines = backlog.split("\n");
  const from = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (from < 0) return null;
  const to = lines.findIndex((l, i) => i > from && /^#{1,2} /.test(l));
  return lines.slice(from + 1, to < 0 ? undefined : to).join("\n");
}

/** Why a claim may not be shown yet, or null once every row is ticked. */
function notProven(heading: string | null): string | null {
  if (heading === null) return "the backlog has no rows for it";
  const rows = section(heading);
  if (rows === null) return `the backlog has no section "${heading}"`;
  if (/^\s*- \[ \]/m.test(rows)) return "a row is not ticked";
  if (!/^\s*- \[x\]/im.test(rows)) return "the section has no ticked row";
  return null;
}

const claims = Object.keys(PROVEN) as PhoneClaim[];

describe("phone claims", () => {
  it.each(claims)("%s is shown only once its rows are ticked", (claim) => {
    if (PROVEN[claim]) expect(notProven(BACKLOG_HEADING[claim])).toBeNull();
    else expect(shows(claim)).toBe(false);
  });

  it.each(claims)("%s names a section that exists, or none", (claim) => {
    const heading = BACKLOG_HEADING[claim];
    if (heading !== null) expect(section(heading)).not.toBeNull();
  });

  it("reads an open row, a missing section and a ticked one apart", () => {
    expect(notProven(null)).not.toBeNull();
    expect(notProven("No such section")).not.toBeNull();
    expect(notProven("The recorded coaches (23 December 2026)")).toBe(
      "a row is not ticked"
    );
  });

  it("no workflow builds the site with every claim shown", () => {
    const dir = resolve(root, ".github/workflows");
    for (const file of readdirSync(dir))
      expect(readFileSync(resolve(dir, file), "utf8"), file).not.toContain(
        "VITE_SITE_SHOW_ALL"
      );
    expect(existsSync(resolve(root, ".env.production"))).toBe(false);
  });
});

describe("fixed sentences", () => {
  it("names the voices as the app does", () => {
    // Read, not imported: the picker brings the run screen with it.
    const picker = read("src/components/run/CoachPicker.tsx");
    const names = read("src/lib/coachVoice.ts");
    expect(picker).toMatch(
      /AI_VOICES_LINE = `\$\{.*join\(" and "\)\} are AI voices\.`/
    );
    expect(copy.AI_VOICES).toBe("Lottie and Adam are AI voices.");
    for (const name of ["Lottie", "Adam"]) expect(names).toContain(`"${name}"`);
  });

  it("prints the app's prices", () => {
    expect(copy.PRICES).toEqual({
      yearly: "£39.99",
      monthly: "£8.99",
      yearlyPerMonth: "£3.33 a month",
      monthlyOverAYear: "£107.88",
      savingPercent: 63,
      yearlyValue: 39.99,
      monthlyValue: 8.99,
    });
    expect(copy.FREE_DAYS).toBe(7);
    expect(copy.AI_READS_A_DAY).toBe(15);
  });

  it("says who the example is, in the example's own figures", () => {
    expect(copy.EXAMPLE_LINE).toBe(
      "This is the app’s own output for a 65\u00a0kg runner whose last 10K took 55:00. Yours starts from your own answers."
    );
  });

  it("never says a meal photo stays on the phone", () => {
    expect(copy.PHOTO_WORDS).toContain("goes to Google’s Gemini");
    expect(copy.PHOTO_WORDS).toMatch(/only copy kept/);
  });

  it("keeps the house voice", () => {
    for (const [name, value] of Object.entries(copy))
      if (typeof value === "string")
        expect(value, name).not.toMatch(/!|—|'|taper/i);
  });
});
