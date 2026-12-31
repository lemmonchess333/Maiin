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
import { MemoryRouter } from "react-router-dom";
import { HistorySkeleton, ProgressDayOneSkeleton } from "../LoadingSkeleton";
import { ProgressDayOneView } from "../analytics/ProgressDayOne";
import { weekdayKey } from "@/test/firstWeekPlans";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

const history = stripComments(
  readFileSync(resolve(repoRoot, "src/pages/History.tsx"), "utf8")
);

/** What renders each of the overview's blocks, as History writes it. */
const PAGE_BLOCKS: Record<string, string> = {
  title: "title={onPage",
  tabs: "<FilterPills",
  story: "<ProgressStory\n",
  rows: "<AnalyticsGoDeeper",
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

  it("reserves the wrapping title action and the slim tab track before the summary", () => {
    const { container } = render(<HistorySkeleton />);
    const title = container.querySelector('[data-skeleton-for="title"]')!;
    expect(title).toHaveAttribute("aria-hidden", "true");
    expect(title).toHaveClass("flex-wrap");
    expect(title).toHaveTextContent("Progress");
    expect(title).toHaveTextContent("All sessions");
    const track = container.querySelector(
      '[data-skeleton-for="tabs"]'
    )!.firstElementChild!;
    expect(track.className).toContain("44px");
    expect(track.className).not.toContain("0.5rem");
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
    const loading = history.indexOf("periodLoading ? (", period);
    expect(loading, "History's overview loading branch moved").toBeGreaterThan(
      -1
    );
    const branch = history.slice(loading, history.indexOf(") : (", loading));
    expect(branch).toContain("<PeriodSummarySkeleton />");
    expect(loading).toBeLessThan(history.indexOf("</section>", period));
  });

  /* An account the profile says has no counted session waits in the
     first-week card's shape (History's `dayOneExpected`): the title, the
     switch, the card's placeholder 16 pt under it, and the four rows. */
  it("draws the first-week card's shape when asked for day one", () => {
    const { container } = render(<HistorySkeleton dayOne />);
    const blocks = [...container.querySelectorAll("[data-skeleton-for]")].map(
      (el) => el.getAttribute("data-skeleton-for")
    );
    expect(blocks).toEqual(["title", "tabs", "day-one", "rows"]);
    expect(
      container.querySelector('[data-skeleton-for="day-one"]')!.className
    ).toBe("pt-4");
    // The page gives the card the same room.
    expect(history).toMatch(
      /<div className="pt-4">\s*<ProgressDayOneSkeleton \/>/
    );

    expect(
      container.querySelector(
        '[data-skeleton-for="day-one"] [data-skeleton="progress-day-one"]'
      )
    ).not.toBeNull();
    expect(
      container.querySelector('[data-skeleton="performance-card"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-skeleton="period-summary"]')
    ).toBeNull();
  });
});

/* The first-week card's placeholder is the card with its week still being
   read, piece for piece: the stage and its seven columns, then the two
   sentences and the button as stand-ins in the card's own type. A class
   that sets a size on one and not the other is a card that moves as it
   arrives, so each is read from the card as it renders. */
describe("ProgressDayOneSkeleton", () => {
  const classes = (el: Element) => [...el.classList].sort();
  /** The text colours, which a stand-in has no use for. */
  const INK = ["text-foreground", "text-muted-foreground"];
  const withoutInk = (el: Element) =>
    classes(el).filter((name) => !INK.includes(name));

  function both() {
    const card = render(
      <MemoryRouter>
        <ProgressDayOneView
          read={{ status: "loading" }}
          today={weekdayKey(0)}
        />
      </MemoryRouter>
    ).container.firstElementChild!;
    const placeholder = render(<ProgressDayOneSkeleton />).container
      .firstElementChild!;
    return { card, placeholder };
  }

  it("holds the card's week: the stage, seven columns, a track and a letter's disc each", () => {
    const { card, placeholder } = both();
    expect(classes(placeholder)).toEqual(classes(card));

    const stage = card.querySelector(
      '[data-testid="progress-day-one-picture"]'
    )!;
    const standInStage = placeholder.children[0]!;
    expect(classes(standInStage)).toEqual(classes(stage));

    const grid = stage.querySelector("ul")!;
    const standInGrid = standInStage.children[0]!;
    expect(standInStage.children).toHaveLength(stage.children.length);
    expect(classes(standInGrid)).toEqual(classes(grid));

    const days = [...grid.children];
    const standInDays = [...standInGrid.children];
    expect(days).toHaveLength(7);
    expect(standInDays).toHaveLength(7);
    days.forEach((day, at) => {
      const standIn = standInDays[at]!;
      expect(classes(standIn)).toEqual(classes(day));
      const [holder, letter] = [...day.children];
      const [standInHolder, disc] = [...standIn.children];
      expect(classes(standInHolder!)).toEqual(classes(holder!));
      expect(classes(standInHolder!.children[0]!)).toEqual(
        classes(holder!.children[0]!)
      );
      // What sizes the letter sizes its disc.
      for (const name of [
        "aspect-square",
        "w-[1.75em]",
        "max-w-full",
        "text-sm",
        "leading-none",
      ]) {
        expect(letter!.classList.contains(name), `the letter's ${name}`).toBe(
          true
        );
        expect(disc!.classList.contains(name), `the disc's ${name}`).toBe(true);
      }
    });
  });

  it("holds the card's two sentences and its button, in their own type and boxes", () => {
    const { card, placeholder } = both();
    const words = card.querySelector('[role="status"]')!;
    const standInWords = placeholder.children[1]!;
    expect(classes(standInWords)).toEqual(classes(words));
    expect(classes(standInWords.children[0]!)).toEqual(
      classes(words.children[0]!)
    );

    const lines = [...words.querySelectorAll("p")];
    const standInLines = [...standInWords.querySelectorAll("p")];
    expect(lines).toHaveLength(2);
    expect(standInLines).toHaveLength(2);
    lines.forEach((line, at) => {
      const standIn = standInLines[at]!;
      // The same words in the same type break at the same place.
      expect(standIn.textContent).toBe(line.textContent);
      expect(classes(standIn)).toEqual(withoutInk(line));
    });

    const button = words.querySelector("a")!;
    const standInButton = standInWords.children[1]!;
    expect(standInButton.textContent).toBe(button.textContent);
    for (const name of [
      "inline-flex",
      "items-center",
      "justify-center",
      "rounded-full",
      "font-semibold",
      "min-h-[44px]",
      "px-[16px]",
      "text-sm",
    ]) {
      expect(button.classList.contains(name), `the button's ${name}`).toBe(
        true
      );
      expect(
        standInButton.classList.contains(name),
        `the stand-in's ${name}`
      ).toBe(true);
    }
  });

  it("says none of the card's words", () => {
    const { placeholder } = both();
    expect(placeholder.getAttribute("aria-label")).toBe("Loading");
    expect(placeholder.querySelector("a, button")).toBeNull();
    // Every stand-in that holds words is hidden from a screen reader.
    const spoken = [...placeholder.querySelectorAll("*")].filter(
      (el) =>
        [...el.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()
        ) && !el.closest("[aria-hidden]")
    );
    expect(spoken).toEqual([]);
  });
});
