/** The session on a Space's newest post, as its figure and picture say it
 *  on the Feed's card, in the reader's own units. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { group } from "@/test/localeGrouping";
import type { SpacePostActivitySnapshot } from "../spaceTypes";

const units = vi.hoisted(() => ({ distance: "km", lift: "kg" }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => units.distance,
}));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => units.lift }));

import SpaceSessionLead from "../SpaceSessionLead";

const draw = (activity: SpacePostActivitySnapshot) =>
  render(<SpaceSessionLead activity={activity} />).container;
const figure = (root: HTMLElement) =>
  root.querySelector("[data-lead-figure]")?.textContent;

afterEach(() => {
  cleanup();
  units.distance = "km";
  units.lift = "kg";
});

const RUN: SpacePostActivitySnapshot = {
  type: "run",
  distance: 8400,
  avgPace: 312,
  duration: 2621,
  routePreview: [
    { lat: 51.5, lon: -0.1 },
    { lat: 51.51, lon: -0.11 },
    { lat: 51.52, lon: -0.1 },
  ],
};

describe("a run", () => {
  it("leads with its distance, its pace and time under it, its route beside", () => {
    const root = draw(RUN);
    expect(figure(root)).toBe("8.40 km");
    expect(root).toHaveTextContent(/5:12 \/km\s· 43:41/);
    expect(
      screen.getByRole("img", { name: "Run route map" })
    ).toBeInTheDocument();
  });

  it("is in miles for someone who reads miles", () => {
    units.distance = "mi";
    const root = draw(RUN);
    expect(figure(root)).toBe("5.22 mi");
    expect(root).toHaveTextContent("8:22 /mi");
  });

  it("leads with its time when it has no distance", () => {
    const root = draw({ type: "run", duration: 1800 });
    expect(figure(root)).toBe("30:00");
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("a lift", () => {
  it("leads with the kilos, its exercises under them, its lead lift beside", () => {
    const root = draw({
      type: "workout",
      totalVolume: 2920,
      exerciseCount: 4,
      muscleGroups: ["knee_dominant"],
      leadExerciseId: "squat",
    });
    expect(figure(root)).toBe(`${group(2920)} kg lifted`);
    expect(root).toHaveTextContent("4 exercises");
    expect(root.querySelector("[data-lead-drawing]")).not.toBeNull();
  });

  it("with no lead lift drawn, shows the muscles", () => {
    const root = draw({
      type: "workout",
      totalVolume: 500,
      exerciseCount: 1,
      muscleGroups: ["core"],
    });
    expect(root).toHaveTextContent("1 exercise");
    expect(root.querySelector("[data-lead-drawing]")).toBeNull();
    expect(root.querySelector("svg")).not.toBeNull();
  });

  it("a circuit leads with its moves", () => {
    const root = draw({
      type: "workout",
      totalVolume: 0,
      exerciseCount: 5,
      muscleGroups: [],
      circuit: true,
    });
    expect(figure(root)).toBe("5 moves");
  });
});

it("draws nothing for a session with no figure and no picture", () => {
  expect(draw({ type: "workout", muscleGroups: [] })).toBeEmptyDOMElement();
});
