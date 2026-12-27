/**
 * The calculators run the app's own sums in a visitor's browser, and only
 * the sums. One import in the wrong place would bring sign-in, a native
 * plugin or the programme builder to a page that adds up plates, so each
 * page's imports are walked to the end.
 */
import { describe, expect, it } from "vitest";
import { importGraph } from "../../../../scripts/website/importGraph";

const root = process.cwd();
const PAGES = [
  "Tools",
  "PaceCalculator",
  "OneRepMax",
  "CalorieCalculator",
  "PlateCalculator",
];

/** The four parts of the programme's folder a sum may read: lists of names
 *  and times, with nothing that builds a week. */
const PLAIN = new Set(["runPlanTiming.ts", "programTypes.ts"]);
/** What the app's sums come from that would bring far more than a sum. */
const HEAVY =
  /src\/lib\/(firebase|auth|exercises|analyticsProvider|haptic|monitoring|utils|goalWeightPlan)\b/;

describe.each(PAGES)("%s", (page) => {
  const { files, packages } = importGraph(root, [
    `src/website/pages/tools/${page}.tsx`,
  ]);
  const own = files.map((file) => file.slice(root.length + 1));

  it("brings no account, native or chart library", () => {
    expect(
      packages.filter((name) =>
        /firebase|capacitor|revenuecat|recharts|three|maplibre|framer|sonner|tailwind-merge/.test(
          name
        )
      )
    ).toEqual([]);
  });

  it("brings no part of the app past its sums", () => {
    expect(own.length).toBeGreaterThan(10);
    expect(own.filter((file) => HEAVY.test(file))).toEqual([]);
    expect(
      own.filter(
        (file) =>
          file.startsWith("src/features/") &&
          !PLAIN.has(file.split("/").at(-1) ?? "")
      )
    ).toEqual([]);
    expect(
      own.filter((file) => /^src\/(pages|hooks|components)\//.test(file))
    ).toEqual([]);
  });

  it("sends nothing anywhere", async () => {
    const { readFileSync } = await import("node:fs");
    const site = own.filter((file) => file.startsWith("src/website/tools/"));
    for (const file of site)
      expect(readFileSync(`${root}/${file}`, "utf8"), file).not.toMatch(
        /\bfetch\(|sendBeacon|XMLHttpRequest|logEvent|trackEvent/
      );
  });
});
