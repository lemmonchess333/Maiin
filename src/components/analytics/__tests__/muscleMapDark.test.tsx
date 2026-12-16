import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { THEME } from "@/lib/theme";
import { contrast, distance } from "@/test/colourVision";
import MuscleHeatMap from "../MuscleHeatMap";

const theme = vi.hoisted(() => ({ dark: true }));
vi.mock("@/hooks/useIsDarkTheme", () => ({
  useIsDarkTheme: () => theme.dark,
}));

afterEach(() => {
  cleanup();
});

const CARD_DARK = "#17171B";

function readFigurePalette() {
  const svg = screen.getByTestId("body-model-anterior");
  const bodyColor = svg.getAttribute("data-body-color") ?? "";
  const highlightedColors = (svg.getAttribute("data-tier-colors") ?? "")
    .split(",")
    .filter(Boolean);
  return { bodyColor, highlightedColors };
}

/* Owner, 28 November 2026: the map's figures were dark on dark. The
   untrained body was #2A2A30, 1.25:1 on the card, so the head, the arms
   and every muscle not trained went into the card. */
describe("the muscle map on dark", () => {
  it("draws the untrained body 2:1 or more on the card", () => {
    theme.dark = true;
    render(<MuscleHeatMap data={{ Legs: 12, Chest: 4 }} variant="compact" />);
    const { bodyColor } = readFigurePalette();
    expect(contrast(bodyColor, CARD_DARK)).toBeGreaterThanOrEqual(2);
  });

  it("keeps every trained muscle in a lifting purple, 20 or more from the body in every vision", () => {
    theme.dark = true;
    render(<MuscleHeatMap data={{ Legs: 12, Chest: 4 }} variant="compact" />);
    const { bodyColor, highlightedColors } = readFigurePalette();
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
    const dark = readFigurePalette();
    const byContrast = dark.highlightedColors.map((c) =>
      contrast(c, dark.bodyColor)
    );
    expect(byContrast).toEqual([...byContrast].sort((a, b) => a - b));
    cleanup();

    theme.dark = false;
    render(<MuscleHeatMap data={{ Legs: 12 }} variant="compact" />);
    const light = readFigurePalette();
    const lightContrast = light.highlightedColors.map((c) =>
      contrast(c, light.bodyColor)
    );
    expect(lightContrast).toEqual([...lightContrast].sort((a, b) => a - b));
  });
});
