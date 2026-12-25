/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/haptic", function () {
  return { haptic: vi.fn() };
});

vi.mock("@/lib/homeAnalytics", function () {
  return { track: vi.fn() };
});

import WeightTile from "../WeightTile";

describe("WeightTile", function () {
  it("heads the tile, outside its button, so Home steps through it by heading", function () {
    render(
      <WeightTile
        lastWeight="75.4"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
      />
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Weight" });
    // A heading inside a button is read as the button's name, not as a
    // heading, so it has to sit beside the tile's control.
    expect(heading.closest("button")).toBeNull();
  });

  it("carries no steps: they left Home for Food's activity level offer (Q31)", function () {
    render(
      <WeightTile
        lastWeight="75.4"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
      />
    );
    // Positive anchor first: the tile drew.
    expect(
      screen.getByRole("button", { name: /Weight 75\.4 kg/i })
    ).toBeInTheDocument();
    expect(screen.queryByText(/steps/i)).toBeNull();
    expect(screen.queryByText("Connect Health")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("shows the raw weight number when hideNumber is off (default)", function () {
    render(
      <WeightTile
        lastWeight="75.4"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
      />
    );
    expect(screen.getByText("75.4")).toBeInTheDocument();
    // aria-label announces the figure
    const tile = screen.getByRole("button", { name: /Weight 75\.4 kg/i });
    expect(tile).toBeInTheDocument();
  });

  it("#984: with hideNumber + a weight, the raw figure is NOT rendered but a trend/direction indicator IS", function () {
    render(
      <WeightTile
        lastWeight="75.4"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        hideNumber
        weightTrend="down"
      />
    );

    // Raw number must be gone from the DOM entirely.
    expect(screen.queryByText("75.4")).not.toBeInTheDocument();
    // No unit suffix either.
    expect(screen.queryByText("kg")).not.toBeInTheDocument();

    // Direction/trend phrase is shown instead.
    expect(screen.getByText("Trending down")).toBeInTheDocument();

    // aria-label does NOT announce the raw figure.
    const tile = screen.getByRole("button", {
      // The tile's words as drawn lead the name (WCAG 2.5.3).
      name: /^Weight, Trending down, Logged today\. Log weight$/,
    });
    expect(tile).toBeInTheDocument();
    expect(tile.getAttribute("aria-label") || "").not.toContain("75.4");
  });

  it("#984: trend phrases map to direction", function () {
    const cases: Array<[any, string]> = [
      ["up", "Trending up"],
      ["flat", "Steady"],
      [null, "Tracking"],
    ];
    for (const [trend, phrase] of cases) {
      const { unmount } = render(
        <WeightTile
          lastWeight="80.0"
          weightUnit="kg"
          onLogWeight={vi.fn()}
          lastWeightDate="2 days ago"
          hideNumber
          weightTrend={trend}
        />
      );
      expect(screen.getByText(phrase)).toBeInTheDocument();
      expect(screen.queryByText("80.0")).not.toBeInTheDocument();
      unmount();
    }
  });

  afterEach(function () {
    vi.clearAllMocks();
  });

  it("#984: hideNumber has no effect on the empty state (no weight logged)", function () {
    render(
      <WeightTile
        lastWeight={null}
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="No weigh-ins yet"
        hideNumber
        weightTrend="down"
      />
    );
    // Empty state em-dash and empty-state aria-label preserved.
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /^Weight\. No weigh-ins yet\./,
      })
    ).toBeInTheDocument();
  });

  it("loading with no weight yet: a skeleton, not the empty state", function () {
    render(
      <WeightTile
        lastWeight={null}
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="No weigh-ins yet"
        loading
      />
    );
    expect(screen.getAllByRole("status", { name: /loading/i }).length).toBe(2);
    expect(screen.queryByText("\u2014")).toBeNull();
    expect(screen.queryByText("No weigh-ins yet")).toBeNull();
    expect(
      screen.getByRole("button", { name: /weight loading/i })
    ).toBeInTheDocument();
  });

  it("loading with a weight already known: the number wins over the skeleton", function () {
    render(
      <WeightTile
        lastWeight="75.4"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        loading
      />
    );
    expect(screen.getByText("75.4")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /loading/i })).toBeNull();
  });

  it("loaded with no weight: the empty state, with its log-prompting label", function () {
    render(
      <WeightTile
        lastWeight={null}
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="No weigh-ins yet"
      />
    );
    expect(screen.getByText("\u2014")).toBeInTheDocument();
    expect(screen.getByText("No weigh-ins yet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /no weigh-ins yet/i })
    ).toBeInTheDocument();
  });

  it("renders stone and pounds cleanly without duplicating the unit suffix", function () {
    render(
      <WeightTile
        lastWeight="12 st 7 lb"
        weightUnit="st"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
      />
    );
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("st")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("lb")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /^Weight 12 st 7 lb, Logged today\. Log weight$/,
      })
    ).toBeInTheDocument();
  });

  it("has the pill's words in its name, in the order they are drawn", function () {
    render(
      <WeightTile
        lastWeight="70.0"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="From profile"
        syncStatus="Waiting to sync"
      />
    );
    const tile = screen.getByRole("button", { name: /^Weight/ });
    const words = (text: string) => text.match(/[\p{L}\d.]+/gu)!.join(" ");
    expect(words(tile.getAttribute("aria-label")!.replace(/\. /g, " "))).toBe(
      words(tile.textContent!)
    );
  });

  it("shows a 7-day trend sparkline and signed delta when 2+ weigh-ins exist, hidden under hideNumber", function () {
    const { rerender } = render(
      <WeightTile
        lastWeight="79.5"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        sparklinePoints={[80.2, 80.0, 79.8, 79.5]}
        deltaKg={-0.7}
      />
    );
    expect(screen.getByTestId("weight-sparkline")).toBeInTheDocument();
    expect(screen.getByTestId("weight-tile-delta")).toHaveTextContent(
      "\u22120.7 kg"
    );

    rerender(
      <WeightTile
        lastWeight="79.5"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        sparklinePoints={[80.2, 80.0, 79.8, 79.5]}
        deltaKg={-0.7}
        hideNumber
        weightTrend="down"
      />
    );
    expect(screen.queryByTestId("weight-sparkline")).not.toBeInTheDocument();
    expect(screen.queryByTestId("weight-tile-delta")).not.toBeInTheDocument();
  });

  it("offers Log weight at the foot until there is a line to draw there", function () {
    const tile = (points?: number[]) => (
      <WeightTile
        lastWeight="79.5"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        sparklinePoints={points}
        deltaKg={null}
      />
    );
    const { rerender, container } = render(tile([79.5]));
    expect(screen.getByText("Log weight")).toBeInTheDocument();
    expect(container.querySelector(".lucide-plus")).toBeNull();
    // One button: the words are part of it, not a second control inside it.
    expect(screen.getAllByRole("button")).toHaveLength(1);

    rerender(tile([79.9, 79.5]));
    expect(screen.queryByText("Log weight")).toBeNull();
    expect(container.querySelector(".lucide-plus")).not.toBeNull();
  });

  it("shows the delta period label beside the signed change when provided", function () {
    render(
      <WeightTile
        lastWeight="79.5"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="Logged today"
        sparklinePoints={[80.2, 80.0, 79.8, 79.5]}
        deltaKg={-0.7}
        deltaPeriod="10d"
      />
    );
    expect(screen.getByTestId("weight-tile-delta")).toHaveTextContent(
      "\u22120.7 kg · 10d"
    );
  });
});
