/**
 * The drawing beside an onboarding choice (DS3): an exercise's cut-out,
 * a runner's, a route that grows with the running, or a level
 * as chevrons. Always decorative; the choice's words carry its name.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import ChoiceArt from "../ChoiceArt";

afterEach(cleanup);

describe("ChoiceArt", () => {
  it("draws an exercise as its cut-out, hidden from assistive tech", () => {
    const { container } = render(
      <ChoiceArt art={{ kind: "exercise", id: "db-curl" }} />
    );
    const tile = container.firstElementChild!;
    expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(tile).toHaveAttribute("data-thumb", "drawing");
    expect(container.querySelector("img")?.getAttribute("src")).toMatch(
      /\/form-art\/db-curl\.webp$/
    );
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
  });

  it("draws a runner as the run card's cut-out", () => {
    const { container } = render(
      <ChoiceArt art={{ kind: "run", pose: "run-easy" }} />
    );
    const tile = container.firstElementChild!;
    expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(tile).toHaveAttribute("data-choice-art", "run");
    expect(container.querySelector("img")?.getAttribute("src")).toMatch(
      /\/form-art\/run-easy\.webp$/
    );
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
  });

  it("gives each running level its own route, longer as it goes", () => {
    const routes = ([1, 2, 3] as const).map((distance) => {
      const { container } = render(
        <ChoiceArt art={{ kind: "route", distance }} />
      );
      const d = container.querySelector("path")!.getAttribute("d")!;
      expect(container.firstElementChild).toHaveAttribute(
        "aria-hidden",
        "true"
      );
      // It takes the card's tone rather than naming a colour.
      expect(container.querySelector("svg")).toHaveAttribute(
        "stroke",
        "currentColor"
      );
      cleanup();
      return d;
    });
    expect(new Set(routes).size).toBe(3);
    // More road for more running: each path carries more curve, counted
    // as the coordinates it is drawn through.
    const points = routes.map((d) => (d.match(/-?\d*\.?\d+/g) ?? []).length);
    expect(points[0]).toBeLessThan(points[1]);
    expect(points[1]).toBeLessThan(points[2]);
  });

  it("draws both sports as the runner beside the lifter", () => {
    const { container } = render(<ChoiceArt art={{ kind: "hybrid" }} />);
    const tile = container.firstElementChild!;
    expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(tile).toHaveAttribute("data-choice-art", "hybrid");
    const drawings = [...tile.querySelectorAll("img")].map((img) =>
      img.getAttribute("src")
    );
    expect(drawings).toHaveLength(2);
    expect(drawings[0]).toMatch(/run-easy\.webp$/);
    expect(drawings[1]).toMatch(/db-curl\.webp$/);
  });

  it("puts every drawing on the dark tile, where a pale figure reads in light", () => {
    for (const art of [
      { kind: "exercise", id: "db-curl" },
      { kind: "run", pose: "run-easy" },
      { kind: "hybrid" },
      { kind: "route", distance: 2 },
      { kind: "level", level: 2 },
    ] as const) {
      const { container } = render(<ChoiceArt art={art} />);
      expect(container.firstElementChild!.className).toMatch(
        /(^| )dark on-photo bg-card( |$)/
      );
      cleanup();
    }
  });

  it("draws a level as that many solid chevrons out of three", () => {
    for (const level of [1, 2, 3] as const) {
      const { container } = render(
        <ChoiceArt art={{ kind: "level", level }} />
      );
      const chevrons = [...container.querySelectorAll("polyline")];
      expect(chevrons).toHaveLength(3);
      expect(
        chevrons.filter((c) => c.getAttribute("stroke-opacity") === "1")
      ).toHaveLength(level);
      cleanup();
    }
  });
});
