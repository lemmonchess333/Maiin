/**
 * A guided run on a real run's clock: its lines come between the app's own
 * cues and never on top of one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { restoreRealTimers } from "@/test/fakeTimers";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

import { useAudioCues } from "../useAudioCues";
import { coachedRunOf } from "@/lib/coachedRun";

const run = coachedRunOf("easy-half-hour")!;
let spoken: [number, string][] = [];
let clock = 0;

beforeEach(() => {
  spoken = [];
  clock = 0;
  vi.useFakeTimers();
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    }
  );
  vi.stubGlobal("speechSynthesis", {
    cancel: vi.fn(),
    speak: (u: { text: string }) => {
      if (u.text) spoken.push([clock, u.text]);
    },
    getVoices: () => [],
  });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await restoreRealTimers();
});

/** Runs to `until` a second at a time, as Run.tsx does: the app's cues,
 *  then the guided run. */
function runTo(
  until: number,
  metresPerSecond: number,
  {
    enabled = true,
    frequency = "every_km" as "every_km" | "every_5min",
    from = 0,
  } = {}
) {
  const { result } = renderHook(() =>
    useAudioCues(enabled, frequency, { coached: true })
  );
  act(() => {
    if (from === 0) result.current.speak("Go.");
    for (clock = from; clock <= until; clock++) {
      const metres = clock * metresPerSecond;
      result.current.checkDistanceCue(metres, clock);
      result.current.checkTimeCue(clock, metres);
      result.current.checkCoachedRun(run, clock, metres);
      vi.advanceTimersByTime(1000);
    }
  });
  return result.current;
}

const lines = new Set(run.lines.map((l) => l.say));
const guided = () => spoken.filter(([, text]) => lines.has(text));
const others = () => spoken.filter(([, text]) => !lines.has(text));

describe("a guided run between the app's own cues", () => {
  it.each([
    ["2:40 a km", 6.25, "every_km"],
    // Its second split is 4 seconds after the line at 8:20.
    ["4:12 a km", 1000 / 252, "every_km"],
    ["5:30 a km", 1000 / 330, "every_km"],
    ["10:00 a km", 1000 / 600, "every_km"],
    ["a time every five minutes", 1000 / 330, "every_5min"],
  ] as const)("at %s, keeps clear of every one", (_, speed, frequency) => {
    runTo(30 * 60 + 60, speed, { frequency });
    expect(others().length).toBeGreaterThan(2);
    for (const [at, text] of guided())
      for (const [other] of others())
        expect(
          at >= other + 8 || at < other - 5,
          `${text} at ${at}, a cue at ${other}`
        ).toBe(true);
    // Late by seconds, not lost.
    expect(guided().map(([, text]) => text)).toEqual(
      run.lines.map((l) => l.say)
    );
  });

  it("picks up where the run is after the app was closed", () => {
    runTo(run.lines[4].at + 20, 1000 / 330, { from: run.lines[3].at + 3 });
    expect(guided().map(([, text]) => text)).toEqual([run.lines[4].say]);
  });

  it("says nothing with voice cues off", () => {
    runTo(200, 3, { enabled: false });
    expect(spoken).toEqual([]);
  });
});
