/**
 * Guards LiquidGlassDefs against the Chromium premultiplied-alpha channel-loss
 * regression: zeroing the alpha row on `gOnly` or `bOnly` in an SVG
 * `<feColorMatrix>` causes Skia to premultiply G and B to zero before
 * recombination, turning the entire floating glass tab bar maroon/red.
 */
import { createRef } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/liquidGlass", () => ({
  supportsBackdropSvgFilter: () => true,
  buildGlassRefractionMap: ({
    width,
    height,
  }: {
    width: number;
    height: number;
  }) => ({
    dataUrl: "data:image/png;base64,iVBORw0KGgo=",
    scale: 12,
    width,
    height,
  }),
}));

import LiquidGlassDefs, {
  GLASS_CAPSULE_FILTER_ID,
  GLASS_LENS_FILTER_ID,
} from "../LiquidGlassDefs";

describe("LiquidGlassDefs — premultiplied-alpha RGB channel preservation", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves alpha (row 4 = 0 0 0 1 0) on R, G, and B matrices and recombines via feBlend screen", () => {
    const capsuleRef = createRef<HTMLDivElement>();
    const host = document.createElement("div");
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue({
      width: 340,
      height: 60,
      top: 0,
      left: 0,
      right: 340,
      bottom: 60,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    capsuleRef.current = host;

    let container!: HTMLElement;
    act(() => {
      ({ container } = render(
        <LiquidGlassDefs capsuleRef={capsuleRef} tabCount={5} enabled />
      ));
    });

    for (const filterId of [GLASS_CAPSULE_FILTER_ID, GLASS_LENS_FILTER_ID]) {
      const filter = container.querySelector(`filter[id="${filterId}"]`);
      expect(filter).not.toBeNull();

      const matrices = Array.from(filter!.querySelectorAll("feColorMatrix"));
      expect(matrices).toHaveLength(3);

      for (const matrix of matrices) {
        const values = (matrix.getAttribute("values") ?? "")
          .trim()
          .split(/\s+/)
          .map(Number);
        expect(values).toHaveLength(20);
        // Alpha row (indices 15..19) must pass source alpha through untouched
        // so premultiplied G and B channels survive recombination.
        expect(values.slice(15, 20)).toEqual([0, 0, 0, 1, 0]);
      }

      const blends = Array.from(filter!.querySelectorAll("feBlend"));
      expect(blends).toHaveLength(2);
      for (const blend of blends) {
        expect(blend.getAttribute("mode")).toBe("screen");
      }
    }
  });
});
