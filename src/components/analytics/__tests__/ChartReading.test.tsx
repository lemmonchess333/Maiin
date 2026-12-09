import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import PeriodSummaryCard, { type SummaryFigure } from "../PeriodSummaryCard";
import TrainingWeeksCard from "../TrainingWeeksCard";
import { runningBins, runningFigures } from "@/lib/trainingWeeks";
import type { SummaryBin } from "@/lib/periodSummary";

/**
 * The reading line on the History cards that draw a range of weeks: the
 * chart's figure against the range before, in a sentence. On the
 * overview it stands where "Compared with the 30 days before" stood and
 * follows the figure the chart shows; for an account younger than the
 * range, the line it replaced stays and the reading says when it fills.
 */

const bin = (key: string, current = false): SummaryBin => ({
  key,
  lifts: 2,
  runs: 1,
  volumeKg: 8000,
  distanceM: 9000,
  current,
});
const BINS = [bin("2026-10-19"), bin("2026-10-26"), bin("2026-11-02", true)];

const FIGURES: SummaryFigure[] = [
  {
    metric: "sessions",
    value: "16",
    unit: "sessions",
    change: { direction: "up", text: "5" },
    reading: {
      text: "You trained 5 more sessions than the 30 days before.",
      waiting: false,
    },
  },
  {
    metric: "volume",
    value: "52.8k",
    unit: "kg lifted",
    change: { direction: "down", text: "3.5k kg" },
    reading: {
      text: "You lifted 3.5k kg less than the 30 days before.",
      waiting: false,
    },
  },
  { metric: "distance", value: "52.0", unit: "km run", change: null },
];

function summary(
  overrides: Partial<Parameters<typeof PeriodSummaryCard>[0]> = {}
) {
  return render(
    <PeriodSummaryCard
      title="Last 30 days"
      comparedWith="the 30 days before"
      figures={FIGURES}
      bins={BINS}
      granularity="weekly"
      plannedThisWeek={0}
      distanceUnit="km"
      {...overrides}
    />
  );
}

describe("the overview's period summary", () => {
  it("reads the chart's figure in a sentence where the compared-with line stood", () => {
    summary();
    expect(screen.getByTestId("chart-reading")).toHaveTextContent(
      "You trained 5 more sessions than the 30 days before."
    );
    expect(
      screen.queryByText("Compared with the 30 days before")
    ).not.toBeInTheDocument();
  });

  it("follows the figure the chart shows", () => {
    summary();
    fireEvent.click(screen.getByRole("radio", { name: /kg lifted/ }));
    expect(screen.getByTestId("chart-reading")).toHaveTextContent(
      "You lifted 3.5k kg less than the 30 days before."
    );
  });

  it("keeps the compared-with line for a figure with no reading", () => {
    summary();
    fireEvent.click(screen.getByRole("radio", { name: /km run/ }));
    expect(screen.queryByTestId("chart-reading")).not.toBeInTheDocument();
    expect(
      screen.getByText("Compared with the 30 days before")
    ).toBeInTheDocument();
  });

  it("tells an account younger than the range when it compares, under its join day", () => {
    const waiting = {
      text: "From 3 Dec, this compares with the 30 days before.",
      waiting: true,
    };
    summary({
      comparedWith: null,
      sinceLabel: "Since you joined on 3 Nov",
      figures: FIGURES.map((f) => ({ ...f, change: null, reading: waiting })),
    });
    expect(screen.getByText("Since you joined on 3 Nov")).toBeInTheDocument();
    const line = screen.getByTestId("chart-reading");
    expect(line).toHaveTextContent(waiting.text);
    expect(line.className).toContain("text-muted-foreground");
  });
});

describe("a sport's weeks", () => {
  it("reads the range against the range before under its title", () => {
    render(
      <TrainingWeeksCard
        title="Distance"
        subtitle="Last 30 days"
        figures={runningFigures({
          distanceM: 52_000,
          runs: 3,
          seconds: 18_000,
          unit: "km",
        })}
        bins={BINS}
        granularity="weekly"
        sport="running"
        reading={runningBins("km")}
        average={9}
        averageText="9.0 km"
        verdict={{
          text: "You ran 41.0 km more than the 30 days before.",
          waiting: false,
        }}
      />
    );
    const line = screen.getByTestId("chart-reading");
    expect(line).toHaveTextContent(
      "You ran 41.0 km more than the 30 days before."
    );
    // In the card's own colour: the words carry the verdict.
    expect(line.className).toContain("text-foreground");
    expect(line.className).not.toMatch(/success|warning|destructive/);
  });
});

/* The range before comes from a read that lands after the card is drawn.
   Its sentence used to land with it: on the overview a one-line
   "Compared with…" became a two-line sentence, and on a sport's page a
   line appeared under the title, each pushing the rest of the page down.
   While the read is out the line holds a sentence's place instead. */
describe("a reading still being worked out", () => {
  const HELD = {
    text: "You trained 16 more sessions than the 30 days before.",
    waiting: false,
    pending: true,
  };

  it("holds the sentence's place on the overview, and says nothing yet", () => {
    summary({
      figures: FIGURES.map((f) =>
        f.metric === "sessions" ? { ...f, change: null, reading: HELD } : f
      ),
    });
    const line = screen.getByTestId("chart-reading-pending");
    // The stand-in words size the line and are not there to be read.
    const words = line.firstElementChild!;
    expect(words).toHaveTextContent(HELD.text);
    expect(words).toHaveAttribute("aria-hidden", "true");
    expect(words.className).toMatch(/\btext-transparent\b/);
    expect(screen.queryByTestId("chart-reading")).not.toBeInTheDocument();
    // In the sentence's place, not beside the line it replaces.
    expect(
      screen.queryByText("Compared with the 30 days before")
    ).not.toBeInTheDocument();
  });

  it("is set in the type the sentence will be", () => {
    const { unmount } = summary({
      figures: FIGURES.map((f) =>
        f.metric === "sessions" ? { ...f, reading: HELD } : f
      ),
    });
    const held = screen
      .getByTestId("chart-reading-pending")
      .className.split(" ")
      .filter((token) => /^(text-(xs|sm|base|pretty)|font-|mt-)/.test(token))
      .sort();
    unmount();
    summary();
    const real = screen
      .getByTestId("chart-reading")
      .className.split(" ")
      .filter((token) => /^(text-(xs|sm|base|pretty)|font-|mt-)/.test(token))
      .sort();
    expect(held).toEqual(real);
  });

  it("holds the figure's change line with it", () => {
    /* A runner with no lifting has no change under any figure until the
       range before is read, and the figures' row grew a line when it
       landed. */
    const { unmount } = summary({
      figures: FIGURES.map((f) => ({
        ...f,
        change: null,
        reading: f.metric === "sessions" ? HELD : null,
      })),
    });
    const held = screen.getByTestId("change-pending");
    expect(held.closest("button")).toHaveTextContent(/sessions/);
    expect(held).toHaveAttribute("aria-hidden", "true");
    const type = (el: Element) =>
      el.className
        .split(" ")
        .filter((token) => /^(block|text-(xs|sm|base)|font-)/.test(token))
        .sort();
    const heldType = type(held);
    unmount();
    // The real line, in the same type.
    summary();
    const real = screen
      .getByRole("radio", { name: /sessions/ })
      .querySelector("span.text-xs")!;
    expect(heldType).toEqual(type(real));
    expect(screen.queryByTestId("change-pending")).toBeNull();
  });

  it("holds a sport's verdict line under its title", () => {
    render(
      <TrainingWeeksCard
        title="Distance"
        subtitle="Last 30 days"
        figures={runningFigures({
          distanceM: 52_000,
          runs: 3,
          seconds: 18_000,
          unit: "km",
        })}
        bins={BINS}
        granularity="weekly"
        sport="running"
        reading={runningBins("km")}
        average={null}
        averageText=""
        verdict={{
          text: "You ran 52.0 km more than the 30 days before.",
          waiting: false,
          pending: true,
        }}
      />
    );
    expect(screen.getByTestId("chart-reading-pending")).toBeInTheDocument();
    expect(screen.queryByTestId("chart-reading")).not.toBeInTheDocument();
  });
});
