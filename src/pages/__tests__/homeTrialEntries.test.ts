/**
 * Every route from Home into the offer page carries its entry tag, and
 * the page's one Pro offer sits at its foot.
 *
 * No Home suite stages the trial surfaces (the countdown strip, the
 * trial-ended prompt), so the destinations are pinned at source: an
 * untagged `/upgrade` from Home would land on the plans with the funnel
 * unable to tell a trial-countdown tap from any other entry.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const home = readFileSync(resolve(__dirname, "../Home.tsx"), "utf8");
const offer = readFileSync(
  resolve(__dirname, "../../components/home/HomeProOffer.tsx"),
  "utf8"
);

describe("Home → offer page entries", () => {
  it("the trial countdown strip is tagged as the strip", () => {
    const start = offer.indexOf("if (trialDaysLeft !== null) {");
    expect(start).toBeGreaterThan(0);
    const block = offer.slice(start, offer.indexOf("</button>", start));
    expect(block).toMatch(/navigate\("\/upgrade\?from=trial_strip"\)/);
  });

  it("the Pro strip for free accounts is gated by the shared predicate and tagged as the strip", () => {
    const start = offer.indexOf("if (!showStrip) return null;");
    expect(start).toBeGreaterThan(0);
    const block = offer.slice(start, offer.indexOf("</button>", start));
    expect(block).toMatch(/navigate\("\/upgrade\?from=home_strip"\)/);
    expect(home).toMatch(/shouldShowHomeProStrip\(\{[\s\S]*hadPriorHomeVisit,/);
    expect(home).toMatch(/showStrip=\{showProStrip && !trialSurface\.active\}/);
  });

  it("nothing on Home reaches the offer page untagged", () => {
    for (const src of [home, offer]) {
      expect(src).not.toMatch(/navigate\("\/upgrade"\)/);
      expect(src).not.toMatch(/to="\/upgrade"/);
    }
  });
});

describe("Home's one Pro offer (owner, 28 November 2026)", () => {
  const at = (name: string) =>
    new RegExp(`<${name}(?![A-Za-z0-9_])`).exec(home)?.index ?? -1;

  it("comes after the page's content, never above today's session", () => {
    const offerAt = at("HomeProOffer");
    expect(offerAt).toBeGreaterThan(-1);
    for (const content of [
      "StackedCTACards",
      "WeekStrip",
      "TodayEnergy",
      "WaterCard",
      "WeightTile",
    ]) {
      expect(at(content), content).toBeGreaterThan(-1);
      expect(
        offerAt,
        `${content} must come before the Pro offer`
      ).toBeGreaterThan(at(content));
    }
  });

  it("is rendered once, and Home draws no Pro strip of its own", () => {
    expect(home.match(/<HomeProOffer(?![A-Za-z0-9_])/g)).toHaveLength(1);
    expect(home).not.toContain("from=home_strip");
    expect(home).not.toContain("from=trial_strip");
  });

  it("leaves the store trial's charge reminder at the top: it sells nothing", () => {
    expect(at("TrialEndingStrip")).toBeGreaterThan(-1);
    expect(at("TrialEndingStrip")).toBeLessThan(at("StackedCTACards"));
  });
});
