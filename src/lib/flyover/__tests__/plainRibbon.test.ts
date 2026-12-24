// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFlyoverTrack } from "@/lib/runFlyover";
import { restoreRealTimers } from "@/test/fakeTimers";
import { addPlainRibbon } from "../plainRibbon";

const track = buildFlyoverTrack(
  Array.from({ length: 12 }, (_, i) => ({
    lat: 51.5 + i * 0.001,
    lon: -0.1,
    rawLat: 51.5 + i * 0.001,
    rawLon: -0.1,
    altitude: 5,
    accuracy: 5,
    speed: 3.4,
    timestamp: i * 30_000,
  })),
  330,
  300,
  1_220
)!;
const INK = { trail: "#FF5D7A", tail: "#FFF1DE", runner: "#FFFFFF" };

interface Drawn {
  features: { properties: { part: string } }[];
}

function onMap() {
  const setData = vi.fn<(data: Drawn) => void>();
  const heard = new Map<string, () => void>();
  const map = {
    on: (event: string, fn: () => void) => heard.set(event, fn),
    addSource: vi.fn(),
    addLayer: vi.fn(),
    getSource: () => ({ setData }),
  };
  const run = addPlainRibbon(map as never, track, INK);
  const parts = () =>
    setData.mock.lastCall![0].features.map(({ properties }) => properties.part);
  return { run, setData, parts, heard };
}

describe("the run drawn with the map's own layers", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => restoreRealTimers());

  it("moves ten times a second, however often it is asked", () => {
    const { run, setData } = onMap();
    for (let ms = 0; ms < 1_000; ms += 16) {
      run.moveTo(ms);
      vi.advanceTimersByTime(16);
    }
    expect(setData.mock.calls.length).toBeGreaterThan(5);
    expect(setData.mock.calls.length).toBeLessThan(12);
  });

  it("lets the ghost go at once, for a video's first frame", () => {
    const { run, setData, parts } = onMap();
    run.showGhost({ lat: 51.505, lon: -0.1 });
    expect(parts()).toEqual(["trail", "ghost", "runner"]);
    setData.mockClear();
    run.showGhost(null);
    expect(setData).toHaveBeenCalledTimes(1);
    expect(parts()).toEqual(["trail", "runner"]);
  });

  it("leaves nothing to do on a map that has gone", () => {
    const { run, setData, heard } = onMap();
    run.moveTo(10);
    run.moveTo(20);
    setData.mockClear();
    heard.get("remove")!();
    vi.advanceTimersByTime(1_000);
    expect(setData).not.toHaveBeenCalled();
  });
});
