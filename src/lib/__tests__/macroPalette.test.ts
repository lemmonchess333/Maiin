/**
 * Macro & nutrition palette invariants:
 *   • Standalone labelled macro bars (`THEME.macros` / `MACROS_LIGHT`)
 *     share one unified warm Nutrition hue (`#D9884E` dark / `#D95300` light)
 *     so Home and Food never spawn three competing neon hues beside Lifting
 *     purple, Running coral, and Water teal.
 *   • Multi-part stacked/donut charts without inline segment labels
 *     (`MACRO_SPLIT_DARK` / `MACRO_SPLIT_LIGHT`) use a 3-step monochrome
 *     luminance ramp inside the same warm Nutrition hue family — every
 *     adjacent pair clears >= 15 CIEDE2000 in normal, deuteranopia 100, and
 *     protanopia 100 vision, and every step clears >= 3:1 fill contrast on
 *     its theme's card.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DATA_LIGHT,
  THEME,
  MACROS_LIGHT,
  MACROS_TEXT_LIGHT,
  MACRO_SPLIT_DARK,
  MACRO_SPLIT_LIGHT,
} from "@/lib/theme";
import { useMacroPalette } from "@/hooks/useMacroPalette";

// The palette's one input is the theme: answered here so the hook runs in
// this node suite without a React tree.
const themeIs = vi.hoisted(() => ({ dark: false }));
vi.mock("@/hooks/useIsDarkTheme", () => ({
  useIsDarkTheme: () => themeIs.dark,
}));
import { nutritionRows } from "@/components/analytics/trendRows";
import { distance, contrast } from "@/test/colourVision";

describe("unified single-hue macro bars", () => {
  it("dark standalone macros unify onto canonical warm nutrition terracotta (#D9884E)", () => {
    expect(THEME.macros.protein).toBe(THEME.semantic.nutrition);
    expect(THEME.macros.carbs).toBe(THEME.semantic.nutrition);
    expect(THEME.macros.fat).toBe(THEME.semantic.nutrition);
    expect(contrast(THEME.macros.protein, "#1F1F24")).toBeGreaterThanOrEqual(3);
  });

  it("light standalone macros unify onto the light food orange (#D95300)", () => {
    for (const hex of Object.values(MACROS_LIGHT))
      expect(hex).toBe(DATA_LIGHT.nutrition);
    // A bar: 3:1. Words in the orange take its text step, at 4.5:1.
    expect(contrast(MACROS_LIGHT.protein, "#FFFFFF")).toBeGreaterThanOrEqual(3);
    expect(
      contrast(MACROS_TEXT_LIGHT.nutrition, "#FFFFFF")
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("Progress draws protein's trend through the shared macro palette", () => {
    const rows = nutritionRows({
      daysLogged: 5,
      avgCalories: 2100,
      avgProtein: 140,
      caloriesSeries: [],
      proteinSeries: [],
      showSeries: false,
      targetCalories: 2300,
      targetProtein: 160,
    });
    expect(rows.find((r) => r.key === "protein")?.color).toBe(
      THEME.macros.protein
    );
    const history = readFileSync(
      resolve(process.cwd(), "src/pages/History.tsx"),
      "utf8"
    );
    expect(history).toContain("proteinColor: macroAccent.protein");
  });
});

const SPLIT_SCREENS = {
  dark: { card: "#1F1F24", split: MACRO_SPLIT_DARK },
  light: { card: "#FFFFFF", split: MACRO_SPLIT_LIGHT },
} as const;

describe.each(Object.entries(SPLIT_SCREENS))(
  "monochrome warm macro split ramp in %s",
  (_theme, { card, split }) => {
    const entries = Object.entries(split);

    it("every step clears 3:1 fill contrast on the theme's card", () => {
      for (const [name, hex] of entries) {
        expect(contrast(hex, card), name).toBeGreaterThanOrEqual(3);
      }
    });

    it("every pair is >= 15 CIEDE2000 apart in normal, deuteranopia 100, and protanopia 100", () => {
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const [nameA, hexA] = entries[i];
          const [nameB, hexB] = entries[j];
          const pair = `${nameA} vs ${nameB}`;
          expect(distance(hexA, hexB, "normal"), pair).toBeGreaterThanOrEqual(
            15
          );
          expect(distance(hexA, hexB, "deutan"), pair).toBeGreaterThanOrEqual(
            15
          );
          expect(distance(hexA, hexB, "protan"), pair).toBeGreaterThanOrEqual(
            15
          );
        }
      }
    });
  }
);

/* Every surface a macro's figure or swatch can sit on, read from the
   tokens in index.css: the page, the card, the raised tile, a field, the
   solid sheet and in dark the stage and its panel, each also under the
   macro's own 10% tint (a macro tile).
   The axe capture found the jade fat at 4.27:1 as 14px text on a dark
   surface lighter than the card; the words are the text colour now, with
   the swatch beside them, so this holds the words to 4.5:1 and the
   swatch to 3:1 on every one of them. */
const CSS = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
const DARK_AT = CSS.indexOf(".dark {");
function token(theme: "light" | "dark", name: string): string {
  const block = theme === "light" ? CSS.slice(0, DARK_AT) : CSS.slice(DARK_AT);
  const hex = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (hex) return hex[1].toLowerCase();
  const m = block.match(
    new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`)
  );
  if (!m) throw new Error(`--${name} not found in ${theme}`);
  const [h, sat, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const a = sat * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return (
    "#" +
    [f(0), f(8), f(4)]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}
function tint(fg: string, bg: string, alpha: number): string {
  const ch = (h: string, i: number) =>
    parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return (
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}
const SURFACES = {
  light: ["background", "card", "muted", "input-fill", "surface-solid"],
  dark: [
    "background",
    "card",
    "muted",
    "input-fill",
    "surface-solid",
    "stage",
    "stage-raised",
  ],
} as const;

describe.each(["light", "dark"] as const)(
  "a macro's figure and swatch on every %s surface",
  (theme) => {
    themeIs.dark = theme === "dark";
    const { accent, text } = useMacroPalette();
    const textColour = token(theme, "foreground");

    it.each(["protein", "carbs", "fat"] as const)(
      "%s: its words are the text colour, 4.5:1 or more everywhere",
      (m) => {
        expect(text[m]).toBe("hsl(var(--foreground))");
        for (const name of SURFACES[theme]) {
          const base = token(theme, name);
          for (const ground of [base, tint(accent[m], base, 0.1)])
            expect(
              contrast(textColour, ground),
              `${name}`
            ).toBeGreaterThanOrEqual(4.5);
        }
      }
    );

    it.each(["protein", "fat"] as const)(
      "%s: its swatch is 3:1 or more on every surface and its own tint",
      (m) => {
        for (const name of SURFACES[theme]) {
          const base = token(theme, name);
          for (const ground of [base, tint(accent[m], base, 0.1)])
            expect(
              contrast(accent[m], ground),
              `${name}`
            ).toBeGreaterThanOrEqual(3);
        }
      }
    );
  }
);

describe("no macro's colour is drawn as words", () => {
  it.each([
    // The dot it had: the owner wanted that page back as it was (25 December
    // 2026, DESIGN_DECISIONS §14av).
    ["src/components/settings/NutritionSection.tsx", 3, "MacroDot"],
    // Its three are drawn from one list.
    ["src/components/nutrition/PortionFigures.tsx", 1, "MacroSwatch"],
  ] as const)(
    "%s puts the swatch beside each macro's name",
    (f, count, mark) => {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src.match(new RegExp(`<${mark} `, "g"))?.length).toBe(count);
    }
  );
});
