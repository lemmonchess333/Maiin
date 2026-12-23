/**
 * A coach on the web: the file is fetched once, clips are cut out of it and
 * queued end to end on one audio context, and anything missing says so, for
 * the caller to speak the line instead.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clipRanges,
  coachBusySeconds,
  loadCoach,
  loadCoachedRuns,
  playCue,
  resetCoachForTests,
  stopVoices,
} from "../coachPlayer";
import { coachedRunOf } from "../coachedRun";
import { resetWebAudioForTests, unlockWebAudio } from "../webAudio";

/** One second of sound for each byte, so lengths read straight off. */
class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect() {}
  start(at: number) {
    this.startedAt = at;
  }
  stop() {
    this.stopped = true;
  }
}
let sources: FakeSource[] = [];
let clock = 0;
let allowed = true;
class FakeContext {
  state = "suspended";
  destination = {};
  get currentTime() {
    return clock;
  }
  async resume() {
    if (allowed) this.state = "running";
  }
  async decodeAudioData(data: ArrayBuffer) {
    return { duration: data.byteLength };
  }
  createBufferSource() {
    const s = new FakeSource();
    sources.push(s);
    return s;
  }
}

const INDEX = { "Go.": 4, "Halfway.": 6 };

beforeEach(() => {
  sources = [];
  clock = 0;
  allowed = true;
  resetCoachForTests();
  resetWebAudioForTests();
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      /\.json/.test(url)
        ? Response.json(INDEX)
        : new Response(new Uint8Array(10))
    )
  );
});
afterEach(() => vi.unstubAllGlobals());

async function ready() {
  unlockWebAudio();
  await loadCoach("bright");
}

describe("a coach on the web", () => {
  it("knows where each clip stands from the lengths alone", () => {
    expect([...clipRanges(INDEX)]).toEqual([
      ["Go.", [0, 4]],
      ["Halfway.", [4, 6]],
    ]);
  });

  it("plays a cue's clips one after the other, and the next cue after them", async () => {
    await ready();
    expect(await playCue("bright", "Go. Halfway.")).toBeGreaterThan(0);
    await playCue("bright", "Go.");
    expect(sources.map((s) => [s.startedAt, s.buffer?.duration])).toEqual([
      [0, 4],
      [4, 6],
      [10, 4],
    ]);
    expect(coachBusySeconds()).toBe(14);
    clock = 20;
    expect(coachBusySeconds()).toBe(0);
  });

  it("cuts in when asked, and falls silent when stopped", async () => {
    await ready();
    await playCue("bright", "Halfway.");
    await playCue("bright", "Go.", { interrupt: true });
    expect(sources[0].stopped).toBe(true);
    expect(sources[1].startedAt).toBe(0);
    stopVoices();
    expect(sources[1].stopped).toBe(true);
    expect(coachBusySeconds()).toBe(0);
  });

  it("fetches a coach once, however often it is asked for", async () => {
    await Promise.all([loadCoach("bright"), loadCoach("bright")]);
    await loadCoach("bright");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("plays nothing before its file is there, and tries a failed one again", async () => {
    unlockWebAudio();
    expect(await playCue("bright", "Go.")).toBe(0);
    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    await loadCoach("bright");
    expect(await playCue("bright", "Go.")).toBe(0);
    await loadCoach("bright");
    expect(await playCue("bright", "Go.")).toBeGreaterThan(0);
  });

  it("plays nothing on a page no tap has let make sound", async () => {
    allowed = false;
    await ready();
    expect(await playCue("bright", "Go.")).toBe(0);
    expect(sources).toEqual([]);
  });

  it("comes back for the next line after a call took the sound away", async () => {
    allowed = false;
    await ready();
    expect(await playCue("bright", "Go.")).toBe(0);
    allowed = true;
    expect(await playCue("bright", "Go.")).toBeGreaterThan(0);
  });

  it("plays a guided run's line whole, from the coach's other file", async () => {
    const [{ say }] = coachedRunOf("easy-half-hour")!.lines;
    await ready();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await playCue("bright", say)).toBe(0);
    // Its index comes with the code, so the sound is all there is to fetch.
    await loadCoachedRuns("bright");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(await playCue("bright", say)).toBeGreaterThan(0);
    await playCue("bright", "Go.");
    expect(sources).toHaveLength(2);
  });

  it("plays nothing for a line that was never recorded", async () => {
    await ready();
    expect(await playCue("bright", "Go. Kennedy shuffle.")).toBe(0);
    expect(sources).toEqual([]);
  });
});
