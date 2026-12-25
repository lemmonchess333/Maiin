// @vitest-environment jsdom
/**
 * A free runner's recent runs hold their own place while the runs are
 * read. The placeholder was two short bars, 36 px, for a card of 84: the
 * offer cards and "Edit run plan" under it dropped 48 px each time the
 * Run tab opened. Now the block draws the structure it will have, with
 * its words unseen, in the shape this account last had on this phone.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import FreeRunRecent from "../FreeRunRecent";
import { localWeekKey } from "@/lib/dateHelpers";

const DAY_MS = 24 * 60 * 60 * 1000;
const now = new Date();
const weekKey = localWeekKey(now);

type Props = ComponentProps<typeof FreeRunRecent>;

const run = (daysAgo: number) => ({
  distance: 5200,
  duration: 1722,
  avgPace: 331,
  completedAt: new Date(now.getTime() - daysAgo * DAY_MS),
});

/** A runner with a run this week: the card with all three parts. */
const withWeek: Props = {
  loading: false,
  cadence: { kind: "cadence", count: 3, weeks: 4 },
  week: { metres: 12300, runs: 2, avgPace: 330 },
  lastRun: run(0),
  unit: "km",
  uid: "u1",
  now,
  weekKey,
  newAccount: false,
};

/** The account's runs not read yet. What the props say of the runs is
 *  the empty list a reader holds before its first answer. */
const reading: Props = {
  ...withWeek,
  loading: true,
  cadence: { kind: "cold-start" },
  week: null,
  lastRun: null,
};

/** The classes of each line and block, in order: the block's shape. */
function shape(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("p, .grid")).map(
    (el) => `${el.tagName.toLowerCase()}.${el.className}`
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("FreeRunRecent, loaded", () => {
  it("draws the cadence, this week's figures and the last run", () => {
    render(<FreeRunRecent {...withWeek} />);
    expect(
      screen.getByText("You’ve run 3× in the last 4 weeks")
    ).toBeInTheDocument();
    expect(screen.getByText("This week")).toBeInTheDocument();
    expect(screen.getByText("12.3")).toBeInTheDocument();
    expect(screen.getByText("Last run")).toBeInTheDocument();
    expect(document.querySelector(".ds-skeleton")).toBeNull();
    expect(document.querySelector("[aria-busy]")).toBeNull();
  });

  it("draws the first-run sentence for an account with no run", () => {
    render(
      <FreeRunRecent
        {...withWeek}
        cadence={{ kind: "cold-start" }}
        week={null}
        lastRun={null}
      />
    );
    expect(
      screen.getByText(
        "Track your first run to see weekly distance and pace trends here."
      )
    ).toBeInTheDocument();
  });
});

describe("FreeRunRecent, while the runs are read", () => {
  it("holds the place of the shape this account last had", () => {
    const loaded = render(<FreeRunRecent {...withWeek} />);
    const drawn = shape(loaded.container);
    loaded.unmount();

    const { container } = render(<FreeRunRecent {...reading} />);
    // The same lines and the same figures row, in the same classes, so
    // the placeholder is the height of what replaces it at any text size.
    expect(shape(container)).toEqual(drawn);
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    // Unseen and unread: every word of it is kept from a screen reader,
    // since they stand for runs that have not been read.
    const words = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      expect(
        words.currentNode.parentElement?.closest("[aria-hidden='true']")
      ).not.toBeNull();
    }
    // One fill a line, one over the three figures and one over the last run.
    expect(container.querySelectorAll(".ds-skeleton").length).toBe(5);
  });

  it("leaves the week's figures out once the week has turned", () => {
    const lastWeek = localWeekKey(new Date(now.getTime() - 7 * DAY_MS));
    render(
      <FreeRunRecent {...withWeek} lastRun={run(6)} weekKey={lastWeek} />
    ).unmount();

    const { container } = render(<FreeRunRecent {...reading} />);
    expect(container.querySelector(".grid")).toBeNull();
    expect(shape(container)).toEqual([
      "p.text-sm font-semibold text-foreground",
      "p.text-xs font-medium text-muted-foreground",
      "p.text-sm overflow-hidden text-muted-foreground leading-snug mt-1",
    ]);
  });

  it("holds the sentence's place once the last run is over four weeks old", () => {
    render(
      <FreeRunRecent {...withWeek} week={null} lastRun={run(27)} />
    ).unmount();

    const later = new Date(now.getTime() + 2 * DAY_MS);
    const { container } = render(
      <FreeRunRecent {...reading} now={later} weekKey={localWeekKey(later)} />
    );
    expect(shape(container)).toEqual(["p.text-xs text-muted-foreground"]);
    expect(container.textContent).toContain("Your last run was 29 days ago.");
  });

  it("with nothing remembered, holds the card a runner has on most days", () => {
    const { container } = render(<FreeRunRecent {...reading} />);
    expect(shape(container)).toEqual([
      "p.text-sm font-semibold text-foreground",
      "p.text-xs font-medium text-muted-foreground",
      "p.text-sm overflow-hidden text-muted-foreground leading-snug mt-1",
    ]);
  });

  it("with nothing remembered, holds the first-run sentence for an account that has saved no session", () => {
    const { container } = render(<FreeRunRecent {...reading} newAccount />);
    expect(shape(container)).toEqual(["p.text-xs text-muted-foreground"]);
    expect(container.textContent).toContain("Track your first run");
  });

  it("keeps one account's shape from the next account on the phone", () => {
    render(<FreeRunRecent {...withWeek} />).unmount();
    const { container } = render(
      <FreeRunRecent {...reading} uid="u2" newAccount />
    );
    expect(shape(container)).toEqual(["p.text-xs text-muted-foreground"]);
  });

  it("does not remember what a failed read drew", () => {
    render(
      <FreeRunRecent
        {...withWeek}
        failed
        cadence={{ kind: "cold-start" }}
        week={null}
        lastRun={null}
      />
    ).unmount();
    // Nothing kept: the default card, not the first-run sentence the
    // failed read showed.
    const { container } = render(<FreeRunRecent {...reading} />);
    expect(shape(container)).toEqual([
      "p.text-sm font-semibold text-foreground",
      "p.text-xs font-medium text-muted-foreground",
      "p.text-sm overflow-hidden text-muted-foreground leading-snug mt-1",
    ]);
  });
});
