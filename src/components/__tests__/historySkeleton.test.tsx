/**
 * Analytics' placeholder follows the page it stands in for (Pol1).
 *
 * The route-level placeholder had drifted to a title, two rows of pills,
 * three tiles and a card while the page had become a title, the Analytics
 * / PRs / Badges switch, Performance, the range and the range card, so the
 * whole page reshuffled as it arrived; and Performance's own placeholder
 * was shorter than its card, so the score landing dropped everything
 * under it about 70 px. (The card has had a row under it, "Score
 * details", since Trim1 call 5; the placeholders hold its place too.)
 *
 * The page's order is read from History.tsx's SOURCE, as the History
 * tests beside this one do: History mounts charts and several Firestore
 * hooks, and what has to hold here is only which section comes first.
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { HistorySkeleton } from "../LoadingSkeleton";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

const history = stripComments(
  readFileSync(resolve(repoRoot, "src/pages/History.tsx"), "utf8")
);

/** What renders each of the overview's blocks, as History writes it. */
const PAGE_BLOCKS: Record<string, string> = {
  title: 'title="Progress"',
  tabs: "<FilterPills",
  performance: "<PerformanceSection",
  /* The overview's range heads its "This period" section, under
     Performance (owner, 28 November 2026). A page draws its own pill,
     beside the way back, higher in the file. */
  range: '<section aria-label="This period"',
  "period-summary": "<PeriodSummaryCard",
};

describe("HistorySkeleton", () => {
  it("draws the overview's blocks in the page's own order", () => {
    const pageOrder = Object.entries(PAGE_BLOCKS)
      .map(([block, marker]) => {
        const at = history.indexOf(marker);
        expect(at, `History no longer renders ${marker}`).toBeGreaterThan(-1);
        expect(
          history.indexOf(marker, at + 1),
          `${marker} renders twice; say which one this block is`
        ).toBe(-1);
        return { block, at };
      })
      .sort((a, b) => a.at - b.at)
      .map(({ block }) => block);

    const { container } = render(<HistorySkeleton />);
    const skeletonOrder = [
      ...container.querySelectorAll("[data-skeleton-for]"),
    ].map((el) => el.getAttribute("data-skeleton-for"));

    expect(skeletonOrder).toEqual(pageOrder);
  });

  it("draws This period's heading, range and card together, as the page does", () => {
    const { container } = render(<HistorySkeleton />);
    const period = container.querySelector('[data-skeleton-for="range"]')!;
    // The heading's line, the range's track and the card, in that order.
    expect(period.children).toHaveLength(3);
    expect(
      period.querySelector('[data-skeleton-for="period-summary"]')
    ).not.toBeNull();
    expect(period.className).toContain("space-y-3");
  });

  it("uses the cards' own placeholders, so the page and its loading states share them", () => {
    const { container } = render(<HistorySkeleton />);
    expect(
      container.querySelector(
        '[data-skeleton-for="performance"] [data-skeleton="performance-card"]'
      )
    ).not.toBeNull();
    expect(
      container.querySelector(
        '[data-skeleton-for="period-summary"] [data-skeleton="period-summary"]'
      )
    ).not.toBeNull();
  });

  it("holds the range card's place with its placeholder while the range loads", () => {
    /* Inside "This period", whose own condition is the overview's. */
    const period = history.indexOf('<section aria-label="This period"');
    expect(period, "History's This period section moved").toBeGreaterThan(-1);
    const loading = history.indexOf(
      'filter === "analytics" && dataLoading && (',
      period
    );
    expect(loading, "History's overview loading branch moved").toBeGreaterThan(
      -1
    );
    const branch = history.slice(loading, history.indexOf(")}", loading));
    expect(branch).toContain("<PeriodSummarySkeleton />");
    expect(loading).toBeLessThan(history.indexOf("</section>", period));
  });
});
