// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Map as MapLibreMap } from "maplibre-gl";
import { createMap, removeMap } from "../createMap";

/* The real library, on purpose: jsdom has no WebGL2, as a phone sometimes has
   none to give. A new version that says so another way fails here. */
const options = (container: HTMLElement) => ({
  container,
  style: { version: 8 as const, sources: {}, layers: [] },
});

afterEach(() => vi.restoreAllMocks());

describe("a map with no WebGL2 to draw with", () => {
  it("is half made by MapLibre, and throws only when it is closed", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const map = new MapLibreMap(options(document.createElement("div")));
    expect(() => map.remove()).toThrow(TypeError);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => removeMap(map)).not.toThrow();
  });

  it("is thrown by createMap, which leaves its box as it was", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const box = document.createElement("div");
    box.className = "size-full";
    box.innerHTML = "<p>Ours</p>";
    expect(() => createMap(options(box))).toThrow(/WebGL2/);
    expect(box.outerHTML).toBe('<div class="size-full"><p>Ours</p></div>');
  });
});
