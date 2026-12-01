/**
 * Every chart comes in the same way (owner, 29 November 2026), or stands
 * still for a reason written here.
 *
 * Recharts' own entrance is a requestAnimationFrame loop that ignores
 * Reduce Motion, so every Recharts series keeps it off
 * (`isAnimationActive={false}`), and a chart comes in through
 * `useChartEntrance`, which plays it on the compositor once per visit. A
 * file that renders a Recharts chart either calls the hook or is named
 * below with its reason. A new chart that does neither fails here rather
 * than standing still unnoticed beside charts that move.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = resolve(here, "../../..");

/** Charts that stand still, and why. */
const STILL: Record<string, string> = {
  "components/analytics/PerformanceIndexChart.tsx":
    "Opens in place under Score details, on a tap made to read it: an " +
    "entrance that hides half of a six-week trend buys nothing there.",
  "components/analytics/StatCard.tsx":
    "Its one home is Score details, beside the score chart, which stands " +
    "still for the reason above.",
};

/** Each Recharts series' opening tag, brace-matched: its props hold
 *  arrow functions, whose `=>` a plain `[^>]*` would stop at. */
function seriesTags(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/<(Bar|Line|Area|Scatter|Pie)\b/g)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < body.length; i++) {
      const c = body[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push(body.slice(m.index, i + 1));
  }
  return out;
}

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "__tests__" || entry === "node_modules") continue;
      tsxFiles(full, out);
    } else if (entry.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const charts = tsxFiles(srcRoot)
  .map((f) => ({
    path: f.slice(srcRoot.length + 1).replaceAll("\\", "/"),
    body: readFileSync(f, "utf8"),
  }))
  .filter(({ body }) => /from\s+"recharts"/.test(body));

describe("every chart comes in the same way", () => {
  it("finds the charts", () => {
    expect(charts.length).toBeGreaterThanOrEqual(8);
  });

  it.each(charts.map((c) => [c.path, c.body]))(
    "%s keeps Recharts' own entrance off on every series",
    (_path, body) => {
      for (const tag of seriesTags(body)) {
        expect(tag).toContain("isAnimationActive={false}");
      }
    }
  );

  it.each(charts.map((c) => [c.path, c.body]))(
    "%s comes in through useChartEntrance or says why it stands still",
    (path, body) => {
      const moves =
        body.includes("useChartEntrance(") ||
        body.includes("useChartEntrance<");
      expect(moves || path in STILL).toBe(true);
      expect(moves && path in STILL).toBe(false);
    }
  );

  it("names only charts that exist", () => {
    for (const path of Object.keys(STILL)) {
      expect(charts.map((c) => c.path)).toContain(path);
    }
  });
});
