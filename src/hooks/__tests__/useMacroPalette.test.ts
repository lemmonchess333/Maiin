/**
 * Tests for `useMacroPalette` — the dark-mode-aware macro colour
 * palette consumed by every food/macro display surface.
 *
 * The palette has two tracks:
 *   - accent: the identity colour (tile backgrounds at 10% alpha,
 *             chart fills, dots), at each theme's own value.
 *   - text: contrast-safe values for text. Bright in dark mode
 *           (high contrast on the dark card); darker variants in light
 *           mode so labels clear WCAG AA on white.
 *
 * Tests pin:
 *   1. Light mode: text uses MACROS_TEXT_LIGHT.
 *   2. Dark mode: text uses the brand accent values.
 *   3. Live update when the user toggles dark mode (Settings writes
 *      .dark on the root element).
 *   4. accent track stays stable across mode flips.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useMacroPalette } from "../useMacroPalette";
import {
  DATA_LIGHT,
  THEME,
  MACROS_LIGHT,
  MACROS_TEXT_LIGHT,
  MACRO_SPLIT_DARK,
  MACRO_SPLIT_LIGHT,
} from "@/lib/theme";

beforeEach(() => {
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  document.documentElement.classList.remove("dark");
});

describe("useMacroPalette — light mode (default)", () => {
  it("text track: the macros' words are the text colour, calories its AA orange", () => {
    const { result } = renderHook(() => useMacroPalette());
    expect(result.current.text.protein).toBe("hsl(var(--foreground))");
    expect(result.current.text.carbs).toBe("hsl(var(--foreground))");
    expect(result.current.text.fat).toBe("hsl(var(--foreground))");
    expect(result.current.text.nutrition).toBe(MACROS_TEXT_LIGHT.nutrition);
  });

  it("accent track uses the unified light nutrition fill and split exposes the 3-step light ramp", () => {
    const { result } = renderHook(() => useMacroPalette());
    expect(result.current.accent.protein).toBe(MACROS_LIGHT.protein);
    expect(result.current.accent.carbs).toBe(MACROS_LIGHT.carbs);
    expect(result.current.accent.fat).toBe(MACROS_LIGHT.fat);
    expect(result.current.accent.nutrition).toBe(DATA_LIGHT.nutrition);
    expect(result.current.split).toEqual(MACRO_SPLIT_LIGHT);
  });
  it("icon track keeps macro glyphs neutral grey in light mode", () => {
    const { result } = renderHook(() => useMacroPalette());
    expect(result.current.icon.protein).toBe("hsl(var(--muted-foreground))");
    expect(result.current.icon.carbs).toBe("hsl(var(--muted-foreground))");
    expect(result.current.icon.fat).toBe("hsl(var(--muted-foreground))");
    expect(result.current.icon.nutrition).toBe(DATA_LIGHT.nutrition);
  });
});

describe("useMacroPalette — dark mode", () => {
  it("text track stays foreground, accent unifies onto nutrition terracotta, split uses dark ramp, and macro icons stay neutral grey", () => {
    document.documentElement.classList.add("dark");
    const { result } = renderHook(() => useMacroPalette());
    expect(result.current.text.fat).toBe("hsl(var(--foreground))");
    expect(result.current.text.nutrition).toBe(THEME.semantic.nutrition);
    expect(result.current.accent.fat).toBe(THEME.macros.fat);
    expect(result.current.accent.carbs).toBe(THEME.macros.carbs);
    expect(result.current.split).toEqual(MACRO_SPLIT_DARK);
    expect(result.current.icon.protein).toBe("hsl(var(--muted-foreground))");
    expect(result.current.icon.carbs).toBe("hsl(var(--muted-foreground))");
    expect(result.current.icon.fat).toBe("hsl(var(--muted-foreground))");
  });
});

describe("useMacroPalette — runtime dark-mode toggle", () => {
  it("flips text track when .dark is added to documentElement", async () => {
    const { result } = renderHook(() => useMacroPalette());
    /* Start in light mode. */
    expect(result.current.text.nutrition).toBe(MACROS_TEXT_LIGHT.nutrition);

    /* User toggles dark mode via Settings — adds .dark to the root.
       The MutationObserver in the hook fires and updates the
       palette without a remount. */
    await act(async () => {
      document.documentElement.classList.add("dark");
      /* MutationObserver callbacks are microtask-scheduled. Flush
         the queue. */
      await Promise.resolve();
    });
    expect(result.current.text.nutrition).toBe(THEME.semantic.nutrition);
  });

  it("accent track stays stable across mode flips", () => {
    const { result } = renderHook(() => useMacroPalette());
    const before = { ...result.current.accent };

    act(() => {
      document.documentElement.classList.add("dark");
    });
    expect(result.current.accent).toEqual(before);
  });
});
