import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LiveGhostOffer from "../LiveGhostOffer";
import type { NearbyRouteGhost } from "@/lib/liveGhost";
import type { RouteRun } from "@/lib/runGhost";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km",
}));

afterEach(() => cleanup());

function stubRun(id: string, duration: number, distance = 5000): RouteRun {
  return {
    id,
    startedAt: new Date("2026-06-01T07:00:00Z"),
    completedAt: new Date("2026-06-01T07:25:00Z"),
    distance,
    duration,
    avgPace: duration / (distance / 1000),
    activityType: "easy",
    points: [],
  };
}

const ROUTE: NearbyRouteGhost = {
  id: "best-1",
  times: 4,
  distance: 5000,
  best: stubRun("best-1", 1380),
  last: stubRun("last-1", 1450),
  startDistanceM: 12,
};

describe("LiveGhostOffer (Run32 step 2)", () => {
  it("offers Race your best and toggles racing on tap", () => {
    const onRacingChange = vi.fn();
    render(
      <LiveGhostOffer
        routes={[ROUTE]}
        selectedIndex={0}
        onSelectRoute={vi.fn()}
        activeRoute={ROUTE}
        racing={false}
        onRacingChange={onRacingChange}
        choice="best"
        onChoiceChange={vi.fn()}
        canChoose={true}
      />
    );
    expect(screen.getByText("Race your best")).toBeInTheDocument();
    expect(screen.getByText("4 runs on this route")).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Race against" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Race your best" }));
    expect(onRacingChange).toHaveBeenCalledWith(true);
  });

  it("shows Your best / Last time switch when racing and they differ", () => {
    const onChoiceChange = vi.fn();
    render(
      <LiveGhostOffer
        routes={[ROUTE]}
        selectedIndex={0}
        onSelectRoute={vi.fn()}
        activeRoute={ROUTE}
        racing={true}
        onRacingChange={vi.fn()}
        choice="best"
        onChoiceChange={onChoiceChange}
        canChoose={true}
      />
    );
    const lastTab = screen.getByRole("radio", { name: /Last time \(24:10\)/ });
    fireEvent.click(lastTab);
    expect(onChoiceChange).toHaveBeenCalledWith("last");
  });

  it("uses Race last time on a 1-run route from Run this route again", () => {
    const single: NearbyRouteGhost = {
      id: "only-1",
      times: 1,
      distance: 5000,
      best: stubRun("only-1", 1500),
      last: stubRun("only-1", 1500),
      startDistanceM: 0,
    };
    render(
      <LiveGhostOffer
        routes={[single]}
        selectedIndex={0}
        onSelectRoute={vi.fn()}
        activeRoute={single}
        racing={true}
        onRacingChange={vi.fn()}
        choice="last"
        onChoiceChange={vi.fn()}
        canChoose={false}
      />
    );
    expect(screen.getByText("Race last time")).toBeInTheDocument();
    expect(screen.getByText("1 run on this route")).toBeInTheDocument();
  });

  it("offers a distance-split race ghost for a repeated catalogue race (Run32 step 3)", () => {
    const onChoiceChange = vi.fn();
    const london24 = {
      id: "l24",
      day: "2024-04-21",
      startedAt: new Date("2024-04-21T09:00:00Z"),
      completedAt: new Date("2024-04-21T12:20:00Z"),
      distance: 42195,
      duration: 12000,
      avgPace: 284,
      activityType: "race",
      place: undefined,
      isInvalid: false,
      savedAnyway: false,
      kmSplitSeconds: Array.from({ length: 42 }, () => 284),
      raceEventSpaceId: "london-marathon",
    };
    const london25 = {
      ...london24,
      id: "l25",
      day: "2025-04-27",
      startedAt: new Date("2025-04-27T09:00:00Z"),
      completedAt: new Date("2025-04-27T12:25:00Z"),
      duration: 12300,
    };

    render(
      <LiveGhostOffer
        routes={[]}
        selectedIndex={0}
        onSelectRoute={vi.fn()}
        activeRoute={null}
        raceOffer={{
          eventSpaceId: "london-marathon",
          raceName: "London Marathon",
          times: 2,
          best: london24,
          last: london25,
        }}
        racing={true}
        onRacingChange={vi.fn()}
        choice="best"
        onChoiceChange={onChoiceChange}
        canChoose={true}
      />
    );
    expect(
      screen.getByRole("region", { name: "Race ghost" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Race your best London Marathon")
    ).toBeInTheDocument();
    expect(screen.getByText("by distance splits")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /2025/ }));
    expect(onChoiceChange).toHaveBeenCalledWith("last");
  });
});
