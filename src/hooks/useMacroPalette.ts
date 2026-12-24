import {
  DATA_LIGHT,
  THEME,
  MACROS_LIGHT,
  MACROS_TEXT_LIGHT,
  MACRO_SPLIT_DARK,
  MACRO_SPLIT_LIGHT,
} from "@/lib/theme";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";

/**
 * Returns the nutrition/macro palette across four tracks:
 *   • `accent` — individual labelled macro progress bars, sparklines, and
 *     swatches. All three macros share one unified warm Nutrition hue
 *     (`#D9884E` dark / `#D95300` light, 3:1 or more on a track) so Home and
 *     Food stay cohesive inside a single Nutrition domain colour instead
 *     of spawning three competing neon hues beside Lifting/Running/Water.
 *   • `split`  — 3-step monochrome luminance ramp inside the same warm
 *     Nutrition hue family for multi-part charts without inline segment
 *     labels (`MealMacroBar`, `MacroDistribution`). Every adjacent step
 *     clears >= 15 CIEDE2000 in normal, deuteranopia, and protanopia
 *     vision and >= 3:1 fill contrast on its theme's card.
 *   • `icon`   — neutral muted grey (`hsl(var(--muted-foreground))`) for
 *     macro glyphs beside labelled columns/rows (DESIGN_GUIDE §2: colour
 *     lives on the bar/donut, never rainbow icons); calories keep the
 *     nutrition accent.
 *   • `text`   — neutral foreground for macro words and numbers; calories
 *     keep the nutrition AA text step.
 */
export function useMacroPalette() {
  // Recolours when the theme flips at runtime (Settings writes .dark on
  // the root element).
  const isDark = useIsDarkTheme();

  const accent = {
    protein: isDark ? THEME.macros.protein : MACROS_LIGHT.protein,
    carbs: isDark ? THEME.macros.carbs : MACROS_LIGHT.carbs,
    fat: isDark ? THEME.macros.fat : MACROS_LIGHT.fat,
    nutrition: isDark ? THEME.semantic.nutrition : DATA_LIGHT.nutrition,
  } as const;

  const split = isDark ? MACRO_SPLIT_DARK : MACRO_SPLIT_LIGHT;

  const icon = {
    protein: "hsl(var(--muted-foreground))",
    carbs: "hsl(var(--muted-foreground))",
    fat: "hsl(var(--muted-foreground))",
    nutrition: accent.nutrition,
  } as const;

  const text = {
    protein: "hsl(var(--foreground))",
    carbs: "hsl(var(--foreground))",
    fat: "hsl(var(--foreground))",
    nutrition: isDark ? accent.nutrition : MACROS_TEXT_LIGHT.nutrition,
  } as const;

  return { accent, split, icon, text };
}
