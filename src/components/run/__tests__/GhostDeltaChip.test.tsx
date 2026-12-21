import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import GhostDeltaChip from "../GhostDeltaChip";
import type { GPSPoint } from "@/lib/gps";

afterEach(() => cleanup());

const DUMMY_ROUTE: GPSPoint[] = [
  {
    lat: 51.5,
    lon: -0.1,
    altitude: null,
    accuracy: 5,
    speed: null,
    timestamp: 1_000_000,
    rawLat: 51.5,
    rawLon: -0.1,
  },
  {
    lat: 51.505,
    lon: -0.1,
    altitude: null,
    accuracy: 5,
    speed: null,
    timestamp: 1_180_000,
    rawLat: 51.505,
    rawLon: -0.1,
  },
];

describe("GhostDeltaChip (Run32 step 2)", () => {
  it("renders ahead of your best with accessible label", () => {
    render(
      <GhostDeltaChip
        targetRoute={DUMMY_ROUTE}
        currentPoint={DUMMY_ROUTE[0]}
        elapsedSec={120}
        liveGhost={{ onRoute: true, gapSec: -14, choice: "best" }}
      />
    );
    const chip = screen.getByRole("status", {
      name: "14 s ahead of your best",
    });
    expect(chip).toHaveTextContent("14 s ahead");
  });

  it("renders behind last time with accessible label", () => {
    render(
      <GhostDeltaChip
        targetRoute={DUMMY_ROUTE}
        currentPoint={DUMMY_ROUTE[0]}
        elapsedSec={200}
        liveGhost={{ onRoute: true, gapSec: 65, choice: "last" }}
      />
    );
    const chip = screen.getByRole("status", {
      name: "1 min 5 s behind last time",
    });
    expect(chip).toHaveTextContent("1 min 5 s behind");
  });

  it("renders Level within ±2 seconds", () => {
    render(
      <GhostDeltaChip
        targetRoute={DUMMY_ROUTE}
        currentPoint={DUMMY_ROUTE[0]}
        elapsedSec={100}
        liveGhost={{ onRoute: true, gapSec: 1, choice: "best" }}
      />
    );
    const chip = screen.getByRole("status", { name: "Level with your best" });
    expect(chip).toHaveTextContent("Level");
  });

  it("hides cleanly when off route", () => {
    const { container } = render(
      <GhostDeltaChip
        targetRoute={DUMMY_ROUTE}
        currentPoint={DUMMY_ROUTE[0]}
        elapsedSec={120}
        liveGhost={{ onRoute: false, gapSec: null, choice: "best" }}
      />
    );
    expect(container.firstChild).toBeNull();
  });
});
