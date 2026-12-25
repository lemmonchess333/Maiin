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

const tiles = () => asked.map((url) => Number(url.split("/").at(-1)));

describe("what is read before a flight", () => {
  it("is all of the way, the first seconds first, and each tile once", async () => {
    const { map, seen, at } = mapThat(() => true);
    const ahead = readAhead(map, reel);
    ahead.fetchFrom();
    // Nothing is drawn for it, and the map is where it was.
    expect(seen).toEqual([]);
    expect(at()).toBe(0);
    // One that does not come stops none of the others.
    await vi.advanceTimersByTimeAsync(5_000);
    // 0 and 1 are where it opens, and the map asks for those itself.
    expect(tiles()).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(most).toBe(6);
    // The hills say later where theirs are.
    ahead.fetchFrom();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked).toHaveLength(9);
  });

  it("is drawn in the dark on the way down, and no further", async () => {
    const { map, seen, at } = mapThat(() => true);
    const onWarm = vi.fn();
    const ahead = readAhead(map, reel);
    ahead.fetchFrom();
    ahead.warm(1_500, onWarm);
    // Gone to before its tiles are here, the map would ask for them too.
    await vi.advanceTimersByTimeAsync(90);
    expect(seen).toEqual([]);
    await vi.advanceTimersByTimeAsync(160);
    // Off as soon as it is ready, whatever is still to come further on.
    expect(onWarm).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(4);
    [1.4, 2.2, 3, 0].forEach((y, i) => expect(seen[i]).toBeCloseTo(y, 6));
    expect(at()).toBe(0);
  });

  it("never keeps the flight waiting past its limit", async () => {
    const { map, at } = mapThat((y) => y < 2);
    const onWarm = vi.fn();
    readAhead(map, reel).warm(1_200, onWarm);
    await vi.advanceTimersByTimeAsync(1_190);
    expect(onWarm).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(onWarm).toHaveBeenCalledTimes(1);
    expect(at()).toBe(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(onWarm).toHaveBeenCalledTimes(1);
  });

  it("does not wait at all with no time left to", async () => {
    const { map, at } = mapThat(() => false);
    const onWarm = vi.fn();
    readAhead(map, reel).warm(0, onWarm);
    await vi.advanceTimersByTimeAsync(1);
    expect(onWarm).toHaveBeenCalledTimes(1);
    expect(at()).toBe(0);
  });

  it("stops for a flight that is closed", async () => {
    const { map } = mapThat(() => false);
    const onWarm = vi.fn();
    const ahead = readAhead(map, reel);
    ahead.fetchFrom();
    ahead.warm(1_500, onWarm);
    await vi.advanceTimersByTimeAsync(50);
    ahead.stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onWarm).not.toHaveBeenCalled();
    expect(asked).toHaveLength(6);
  });

  it("is all of the way for a video, whose map waits for each", async () => {
    const { map, seen } = mapThat(() => true);
    fetchWay(map, reel, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked).toHaveLength(11);
    expect(seen).toEqual([]);
  });
});
