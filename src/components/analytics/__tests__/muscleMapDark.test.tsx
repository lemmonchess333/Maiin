import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { THEME } from "@/lib/theme";
import { contrast, distance } from "@/test/colourVision";
import MuscleHeatMap from "../MuscleHeatMap";

/* What the map hands the body diagram, read off its props. */
const drawn = vi.hoisted(() => ({
  props: [] as { bodyColor: string; highlightedColors: string[] }[],
}));
vi.mock("react-body-highlighter", () => ({
  default: (p: { bodyColor: string; highlightedColors: string[] }) => {
    drawn.props.push(p);
    return <svg data-testid="body-model" />;
  },
}));
vi.mock("@/components/BodyMapGlow", () => ({ default: () => null }));
const theme = vi.hoisted(() => ({ dark: true }));
vi.mock("@/hooks/useIsDarkTheme", () => ({
  useIsDarkTheme: () => theme.dark,
}));

afterEach(() => {
  cleanup();
  drawn.props = [];
});

const CARD_DARK = "#17171B";

/* Owner, 28 November 2026: the map's figures were dark on dark. The
   untrained body was #2A2A30, 1.25:1 on the card, so the head, the arms
   and every muscle not trained went into the card. */
describe("the muscle map on dark", () => {
  it("draws the untrained body 2:1 or more on the card", () => {
    theme.dark = true;
    render(<MuscleHeatMap data={{ Legs: 12, Chest: 4 }} variant="compact" />);
    const body = drawn.props[0].bodyColor;
    expect(contrast(body, CARD_DARK)).toBeGreaterThanOrEqual(2);
  });

  it("keeps every trained muscle in a lifting purple, 20 or more from the body in every vision", () => {
    theme.dark = true;
    render(<MuscleHeatMap data={{ Legs: 12, Chest: 4 }} variant="compact" />);
    const { bodyColor, highlightedColors } = drawn.props[0];
    expect([...highlightedColors].sort()).toEqual(
      [THEME.liftingLight, THEME.lifting, THEME.brandStrong].sort()
    );
    for (const c of highlightedColors)
      for (const v of ["normal", "deutan", "protan"] as const)
        expect(distance(c, bodyColor, v), `${c} ${v}`).toBeGreaterThanOrEqual(
          20
        );
  });

  it("draws the most-trained muscles furthest from the body: lightest on dark, darkest on light", () => {
    theme.dark = true;
    render(<MuscleHeatMap data={{ Legs: 12 }} variant="compact" />);
    const dark = drawn.props[0];
    const byContrast = dark.highlightedColors.map((c) =>
      contrast(c, dark.bodyColor)
    );
    expect(byContrast).toEqual([...byContrast].sort((a, b) => a - b));
    cleanup();
    drawn.props = [];

    theme.dark = false;
    render(<MuscleHeatMap data={{ Legs: 12 }} variant="compact" />);
    const light = drawn.props[0];
    const lightContrast = light.highlightedColors.map((c) =>
      contrast(c, light.bodyColor)
    );
    expect(lightContrast).toEqual([...lightContrast].sort((a, b) => a - b));
  });
});
