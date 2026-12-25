import { describe, expect, it, vi } from "vitest";
import type * as maplibregl from "maplibre-gl";
import { cityFromZoom, keepTheCity, withTheCity } from "../cityTiles";

/** Where the camera rests over the whole route. */
const REST = () => 13.03;
/** A tile `far` times as far off as what the camera looks at. */
const asked = (zoom: number, pitch: number, far: number) => {
  const down = Math.cos((pitch * Math.PI) / 180);
  const across = Math.sqrt(Math.max(0, far ** 2 - down ** 2));
  return withTheCity(() => 11, 12.6, REST)(zoom, across, down, 1, 50);
};

describe("the tiles the city is in", () => {
  it("are read under the whole route when the camera rests over it", () => {
    expect(asked(13.03, 56, 0.7)).toBe(14);
    expect(asked(13.03, 56, 1.15)).toBe(14);
    // Blocks of buildings beyond it, into the haze.
    expect(asked(13.03, 56, 2)).toBe(13);
    // As low as it flies, and higher up than it ever does.
    expect(asked(13.03, 68, 0.7)).toBe(14);
  });

  it("are left to MapLibre in flight, further off, and from too high", () => {
    expect(asked(15, 70, 0.7)).toBe(11);
    expect(asked(13.03, 56, 2.5)).toBe(11);
    expect(asked(12.5, 56, 0.7)).toBe(11);
  });

  it("are never coarser than MapLibre would have them", () => {
    expect(withTheCity(() => 15, 12.6, REST)(15, 0, 1, 1, 50)).toBe(15);
  });

  it("are read from further up on a smaller screen, for as much ground", () => {
    expect(cityFromZoom(393, 852)).toBeCloseTo(12.6, 6);
    const small = cityFromZoom(320, 568);
    expect((320 * 568) / 4 ** small).toBeCloseTo((393 * 852) / 4 ** 12.6, 6);
  });

  it("adds to MapLibre's rule for that one source", () => {
    const source: Partial<maplibregl.Source> = {};
    const map = {
      setSourceTileLodParams: vi.fn(() => {
        source.calculateTileZoom = () => 12;
      }),
      getSource: () => source,
    } as unknown as maplibregl.Map;
    keepTheCity(map, 12.6, REST);
    expect(source.calculateTileZoom!(15, 9, 0.3, 1, 50)).toBe(12);
    expect(source.calculateTileZoom!(13.1, 0.4, 0.6, 1, 50)).toBe(14);
  });
});
