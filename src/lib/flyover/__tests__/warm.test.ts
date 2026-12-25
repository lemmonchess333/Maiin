import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { FlightView, Reel } from "../flight";
import type { FlightShots } from "../shots";
import { fetchWay, readAhead } from "../warm";

/** A film 9 s long that goes north at a tile a second. */
const reel = {
  shots: {
    durationMs: 9_000,
    at: (ms: number) => ({ lat: ms / 1000 }),
  } as unknown as FlightShots,
  viewOf: ({ lat }: { lat: number }) =>
    ({ center: [0, lat] }) as unknown as FlightView,
} as unknown as Reel;

/** A map that sees the tile it stands on, and the one ahead of it. */
function mapThat(loads: (y: number) => boolean) {
  let y = 0;
  const seen: number[] = [];
  const tile = (n: number) => ({
    canonical: { url: ([urls]: string[]) => urls.replace("{y}", String(n)) },
  });
  const map = {
    jumpTo: vi.fn(({ center }: FlightView) => (y = center[1])),
    redraw: vi.fn(() => seen.push(y)),
    areTilesLoaded: () => loads(y),
    coveringTiles: () => [tile(Math.floor(y)), tile(Math.floor(y) + 1)],
    getPixelRatio: () => 2,
    getTerrain: () => null,
    getSource: (id: string) =>
      id === "basemap" ? { tiles: ["https://tiles.test/{y}"] } : undefined,
  };
  return { map: map as unknown as MapLibreMap, seen, at: () => y };
}

const asked: string[] = [];
let going = 0;
let most = 0;
beforeEach(() => {
  vi.useFakeTimers();
  asked.length = going = most = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, { signal }: { signal: AbortSignal }) => {
      asked.push(url);
      most = Math.max(most, ++going);
      await new Promise((r) => setTimeout(r, 100));
      going--;
      if (signal.aborted) throw new DOMException("", "AbortError");
      if (url.endsWith("/6")) throw new TypeError("no network");
      return { arrayBuffer: async () => new ArrayBuffer(1) };
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what is read before a flight", () => {
  it("is the first third of it, and it starts where it opens", () => {
    const { map, seen, at } = mapThat(() => true);
    const onWarm = vi.fn();
    readAhead(map, reel, 1_500, onWarm);
    vi.advanceTimersByTime(1_400);
    expect(onWarm).toHaveBeenCalledTimes(1);
    // On along the film, each place drawn, and back to where it opens.
    const way = seen.slice(0, -1);
    expect(way).toEqual([...way].sort((a, b) => a - b));
    expect(way.at(-1)).toBeCloseTo(3, 6);
    expect(way.length).toBeGreaterThanOrEqual(6);
    expect(at()).toBe(0);
  });

  it("never keeps the flight waiting past its limit", () => {
    const { map, at } = mapThat((y) => y < 1);
    const onWarm = vi.fn();
    readAhead(map, reel, 1_200, onWarm);
    vi.advanceTimersByTime(1_190);
    expect(onWarm).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(onWarm).toHaveBeenCalledTimes(1);
    expect(at()).toBe(0);
    vi.advanceTimersByTime(20_000);
    expect(onWarm).toHaveBeenCalledTimes(1);
  });

  it("does not wait at all with no time left to", () => {
    const { map, at } = mapThat(() => false);
    const onWarm = vi.fn();
    readAhead(map, reel, 0, onWarm);
    vi.advanceTimersByTime(1);
    expect(onWarm).toHaveBeenCalledTimes(1);
    expect(at()).toBe(0);
  });

  it("asks for the rest of the way, four at a time, and not twice", async () => {
    const { map } = mapThat(() => true);
    readAhead(map, reel, 1_500, vi.fn());
    // One that does not come stops none of the others.
    await vi.advanceTimersByTimeAsync(5_000);
    const tiles = asked.map((url) => Number(url.split("/").at(-1)));
    // 0 to 4 are what the map itself reads on its visits.
    expect(tiles).toEqual([5, 6, 7, 8, 9, 10]);
    expect(most).toBe(4);
  });

  it("stops for a flight that is closed", async () => {
    const { map } = mapThat(() => false);
    const onWarm = vi.fn();
    const stop = readAhead(map, reel, 1_500, onWarm);
    await vi.advanceTimersByTimeAsync(50);
    stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onWarm).not.toHaveBeenCalled();
    expect(asked).toHaveLength(4);
  });

  it("is all of the way for a video, whose map waits for each", async () => {
    const { map, seen } = mapThat(() => true);
    fetchWay(map, reel, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked).toHaveLength(11);
    expect(seen).toEqual([]);
  });
});
