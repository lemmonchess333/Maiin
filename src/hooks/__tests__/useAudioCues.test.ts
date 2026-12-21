/**
 * Split cues say a number out loud and then judge it. Both halves were
 * wrong, and nothing tested either.
 *
 * `checkDistanceCue` was handed `calculatePace(gps.distance, elapsed)` —
 * the CUMULATIVE average — and `splitCue` announced it as "Pace 5:44 per
 * kilometre" alongside "That split was quicker". The announcement was
 * simply the wrong number; the comparison was wrong in a way that got
 * worse the further you ran, because consecutive cumulative averages
 * differ by roughly (split − average) / N. A kilometre a full minute off
 * pace moves the average 12s at km 5 and 6s at km 10 — under the ±10s
 * threshold — so from about halfway the cue told a fading runner "Right on
 * rhythm".
 *
 * The tests drive the hook the way the run loop does: cumulative metres
 * and cumulative seconds, tick by tick. Speech is asserted through a
 * `speechSynthesis` stub, so what is checked is the sentence the runner
 * actually hears.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

/** Sentences passed to speechSynthesis.speak, in order. */
let spoken: string[] = [];

class FakeUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  lang = "";
  voice: unknown = null;
  constructor(text: string) {
    this.text = text;
  }
}

beforeEach(() => {
  spoken = [];
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("speechSynthesis", {
    cancel: vi.fn(),
    speak: (u: { text: string; volume: number }) => {
      // The priming utterance is empty + silent; not a cue.
      if (u.text) spoken.push(u.text);
    },
    getVoices: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  // Unmount BEFORE dropping the stub: the hook's effect cleanup calls
  // `speechSynthesis.removeEventListener`, and RTL's auto-cleanup would
  // otherwise run after the global had been removed.
  cleanup();
  vi.unstubAllGlobals();
});

import { useAudioCues } from "../useAudioCues";
import { EASY_HR_MARGIN_BPM, EASY_HR_SUSTAIN_S } from "@/lib/hrZones";

/* The cue hook now speaks in the listener's unit, which resolves from the
   auth profile — and `useAuth` throws outside an AuthProvider, which this
   suite doesn't render. Mocked to metric so every existing assertion about
   kilometre markers and "per kilometre" phrasing still describes what the
   hook is being asked to do; the miles behaviour is pinned in
   runCueCopy.test.ts against the pure copy functions. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

function mountCues(frequency: "every_km" | "every_500m" = "every_km") {
  return renderHook(() => useAudioCues(true, frequency));
}

/** Announce successive kilometres, each taking `seconds` to cover. */
function runKms(
  api: ReturnType<typeof useAudioCues>,
  splitSeconds: number[]
): void {
  let metres = 0;
  let elapsed = 0;
  for (const s of splitSeconds) {
    metres += 1000;
    elapsed += s;
    act(() => {
      api.checkDistanceCue(metres, elapsed);
    });
  }
}

describe("split cues announce the split, not the running average", () => {
  it("speaks each kilometre's own pace", () => {
    /* 5:00 then 6:00. The cumulative average after km 2 is 5:30, which is
       what the cue used to say — a pace the runner ran in neither
       kilometre. */
    const { result } = mountCues();
    runKms(result.current, [300, 360]);

    expect(spoken).toHaveLength(2);
    expect(spoken[0]).toContain("5:00");
    expect(spoken[1]).toContain("6:00");
    expect(spoken[1]).not.toContain("5:30");
  });

  it("still names the distance reached", () => {
    const { result } = mountCues();
    runKms(result.current, [300, 300, 300]);
    expect(spoken[0]).toContain("1 kilometre");
    expect(spoken[2]).toContain("3 kilometres");
  });

  it("calls a slower kilometre slower — deep into a long run", () => {
    /* THE regression. Eight steady kilometres, then one a minute slower.
       On cumulative averages that ninth split moved the number by ~7s,
       under the ±10s threshold, so the runner was told they were on
       rhythm. */
    const { result } = mountCues();
    runKms(result.current, [300, 300, 300, 300, 300, 300, 300, 300, 360]);

    const last = spoken[spoken.length - 1];
    expect(last).toContain("6:00");
    expect(last).toMatch(/slower|Settle back in|rhythm again/i);
    expect(last).not.toMatch(/Right on rhythm|Steady as you like|Locked in/i);
  });

  it("calls a faster kilometre faster, equally late in the run", () => {
    // The mirror case, so "always says slower" cannot pass the test above.
    const { result } = mountCues();
    runKms(result.current, [360, 360, 360, 360, 360, 360, 360, 360, 300]);

    const last = spoken[spoken.length - 1];
    expect(last).toMatch(/[Qq]uicker|building speed/i);
  });

  it("calls an unchanged kilometre steady", () => {
    const { result } = mountCues();
    runKms(result.current, [300, 300, 300]);
    expect(spoken[2]).toMatch(/Right on rhythm|Steady as you like|Locked in/i);
  });

  it("passes no judgement on the very first split", () => {
    // Nothing to compare against; the cue is the distance and pace only.
    const { result } = mountCues();
    runKms(result.current, [300]);
    expect(spoken[0]).toContain("1 kilometre");
    expect(spoken[0]).not.toMatch(/quicker|slower|rhythm|Locked in/i);
  });
});

describe("marker bookkeeping", () => {
  it("announces each marker once, however often it is polled", () => {
    /* The run loop calls this on every GPS tick, several times per second
       — the marker guard is what stops a kilometre being announced
       repeatedly. */
    const { result } = mountCues();
    for (const m of [400, 800, 1000, 1200, 1600, 1900]) {
      act(() => {
        result.current.checkDistanceCue(m, m * 0.3);
      });
    }
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain("1 kilometre");
  });

  it("measures a 500m split over 500m, not over a kilometre", () => {
    /* Half-kilometre mode: 500m in 150s IS 5:00/km. Dividing the segment
       time by a hardcoded kilometre would say 2:30. */
    const { result } = mountCues("every_500m");
    act(() => {
      result.current.checkDistanceCue(500, 150);
    });
    expect(spoken[0]).toContain("0.5 kilometres");
    expect(spoken[0]).toContain("5:00");
  });

  it("starts the next run from scratch after reset", () => {
    /* Without clearing the marker distance and elapsed, the first split of
       the next run is measured against the end of the previous one — a
       negative segment, or an hour-long one if the app sat idle. */
    const { result } = mountCues();
    runKms(result.current, [300, 300]);
    act(() => {
      result.current.reset();
    });
    spoken = [];

    runKms(result.current, [360]);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toContain("1 kilometre");
    expect(spoken[0]).toContain("6:00");
    // First split of a fresh run — no comparison to the old run's splits.
    expect(spoken[0]).not.toMatch(/quicker|slower|rhythm|Locked in/i);
  });

  it("says nothing before the first full marker", () => {
    const { result } = mountCues();
    act(() => {
      result.current.checkDistanceCue(999, 290);
    });
    expect(spoken).toEqual([]);
  });

  it("stays silent when cues are switched off", () => {
    const { result } = renderHook(() => useAudioCues(false, "every_km"));
    act(() => {
      result.current.checkDistanceCue(1000, 300);
    });
    expect(spoken).toEqual([]);
  });
});

describe("pace alerts have a nag budget", () => {
  /* The old alert re-fired on a flat 30-second cooldown for as long as
     the runner was off pace — dozens of times across a tempo, six
     phrasings cycling forever. The budget: per off-pace stretch, three
     spoken alerts at 30s → 60s → 120s spacing, then quiet; and when the
     pace comes back inside the band and holds for 15s, ONE positive
     close-out — so recovering is audible, not just the nagging stopping. */

  const TARGET = 300; // 5:00/km
  const BEHIND = TARGET + 20;
  const ON_PACE = TARGET;

  function drive(
    api: ReturnType<typeof useAudioCues>,
    pace: number,
    from: number,
    to: number,
    step = 5
  ) {
    for (let t = from; t <= to; t += step) {
      act(() => {
        api.checkPaceAlert(pace, TARGET, t);
      });
    }
  }

  it("escalates 30s → 60s → 120s and stops at three per stretch", () => {
    const { result } = mountCues();
    drive(result.current, BEHIND, 0, 30);
    expect(spoken.length).toBe(0); // inside the first 30s grace
    drive(result.current, BEHIND, 35, 95);
    expect(spoken.length).toBe(1); // first at 35; 60s spacing holds the second
    drive(result.current, BEHIND, 100, 215);
    expect(spoken.length).toBe(2); // second at 100; 120s spacing holds the third
    drive(result.current, BEHIND, 220, 900);
    expect(spoken.length).toBe(3); // third at 225 — then quiet, however long it goes
  });

  it("speaks one close-out when pace recovers and holds — then stays quiet", () => {
    const { result } = mountCues();
    drive(result.current, BEHIND, 0, 40); // one alert spoken
    expect(spoken.length).toBe(1);
    drive(result.current, ON_PACE, 45, 55);
    expect(spoken.length).toBe(1); // in band but not yet held 15s
    drive(result.current, ON_PACE, 60, 120);
    expect(spoken.length).toBe(2); // exactly one resolution
    expect(spoken[1]).toMatch(/pace|target/i);
    drive(result.current, ON_PACE, 125, 400);
    expect(spoken.length).toBe(2); // no further chatter while on pace
  });

  it("a brief dip into the band neither resolves nor resets the budget", () => {
    const { result } = mountCues();
    drive(result.current, BEHIND, 0, 40);
    expect(spoken.length).toBe(1);
    drive(result.current, ON_PACE, 45, 50); // 10s in band — under the hold
    drive(result.current, BEHIND, 55, 120);
    // No resolution was spoken, and the stretch kept its count: the next
    // alert obeys the SECOND spacing (60s from t=35 → t=100), not a
    // restarted 30s one.
    expect(spoken.length).toBe(2);
    expect(spoken[1]).not.toMatch(/back on|again/i);
  });

  it("a direction flip opens a fresh budget — which is itself capped", () => {
    const { result } = mountCues();
    drive(result.current, BEHIND, 0, 900); // exhaust the behind budget
    expect(spoken.length).toBe(3);
    // Going the OTHER way is new information — alerts resume…
    drive(result.current, TARGET - 20, 905, 2000);
    // …and the ahead stretch gets its own three, no more.
    expect(spoken.length).toBe(6);
  });

  it("says nothing on pace with no stretch open", () => {
    const { result } = mountCues();
    drive(result.current, ON_PACE, 0, 300);
    expect(spoken.length).toBe(0);
  });
});

describe("per-run variant seed", () => {
  it("two runs with different seeds phrase the same split differently", () => {
    /* Deterministic rotation with no seed replays the identical script
       every run. The seed shifts the starting point of every pool. */
    const first = renderHook(() =>
      useAudioCues(true, "every_km", { variantSeed: 0 })
    );
    runKms(first.result.current, [300, 300]);
    const a = [...spoken];
    spoken = [];
    cleanup();

    const second = renderHook(() =>
      useAudioCues(true, "every_km", { variantSeed: 1 })
    );
    runKms(second.result.current, [300, 300]);
    const b = [...spoken];

    expect(a.length).toBe(2);
    expect(b.length).toBe(2);
    // Same facts spoken (distance + pace), different steady clause.
    expect(a[1]).not.toBe(b[1]);
    expect(first).toBeTruthy();
  });
});

/* Run24 (12), deep dive D17: an easy or a long run going faster than easy
   hears so, spaced and capped like the pace alert, in one direction only and
   with no close-out. */
describe("useAudioCues — the easy cue", () => {
  const EASY_FAST_EDGE = 360; // 6:00 /km, the fast end of easy

  function drive(
    api: ReturnType<typeof useAudioCues>,
    pace: number,
    from: number,
    to: number,
    step = 5
  ) {
    for (let t = from; t <= to; t += step) {
      act(() => {
        api.checkEasyCeiling(pace, EASY_FAST_EDGE, t);
      });
    }
  }

  it("says nothing at easy, or within the margin past its fast end", () => {
    const { result } = mountCues();
    drive(result.current, 400, 0, 600);
    drive(result.current, EASY_FAST_EDGE - 10, 605, 900);
    expect(spoken).toEqual([]);
  });

  it("speaks when faster than easy, spaced 30, 60 and 120 seconds, three at most", () => {
    const { result } = mountCues();
    drive(result.current, 330, 0, 30);
    expect(spoken.length).toBe(0);
    drive(result.current, 330, 35, 95);
    expect(spoken.length).toBe(1);
    expect(spoken[0]).toMatch(/easy/i);
    drive(result.current, 330, 100, 900);
    expect(spoken.length).toBe(3);
  });

  it("ends a stretch quietly once back at easy for 15 seconds", () => {
    const { result } = mountCues();
    drive(result.current, 330, 0, 40);
    expect(spoken.length).toBe(1);
    drive(result.current, 400, 45, 120);
    expect(spoken.length).toBe(1);
    // A fresh stretch: a new budget, after the first spacing.
    drive(result.current, 330, 125, 160);
    expect(spoken.length).toBe(2);
  });
});

/* Run24 (12) with live heart rate: the same calm cue when heart rate stays
   over the top of Zone 2 by more than 3 bpm for a minute. The tests feed a
   reading a second, as a strap does. */
describe("useAudioCues — the easy cue on heart rate", () => {
  const CEILING = 131; // Zone 2's top for a max of 187
  const OVER = CEILING + EASY_HR_MARGIN_BPM + 1;
  const AT_MARGIN = CEILING + EASY_HR_MARGIN_BPM;

  function beats(
    api: ReturnType<typeof useAudioCues>,
    bpm: number,
    from: number,
    to: number
  ) {
    for (let t = from; t <= to; t += 1) {
      act(() => {
        api.checkEasyHeartRate(bpm, CEILING, t);
      });
    }
  }

  it("says nothing just under the line, however long it holds", () => {
    const { result } = mountCues();
    beats(result.current, AT_MARGIN, 0, 900);
    expect(spoken).toEqual([]);
  });

  it("speaks once just over the line has held a minute, and not a second before", () => {
    const { result } = mountCues();
    beats(result.current, OVER, 0, EASY_HR_SUSTAIN_S - 1);
    expect(spoken).toEqual([]);
    beats(result.current, OVER, EASY_HR_SUSTAIN_S, EASY_HR_SUSTAIN_S);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatch(/easy/i);
  });

  it("says nothing for a spike: 45 seconds over, then back at easy", () => {
    const { result } = mountCues();
    for (let i = 0; i < 5; i += 1) {
      const start = i * 120;
      beats(result.current, OVER + 15, start, start + 44);
      beats(result.current, 120, start + 45, start + 119);
    }
    expect(spoken).toEqual([]);
  });

  it("keeps the minute running through a short dip, and ends it after 15 seconds back at easy", () => {
    const { result } = mountCues();
    beats(result.current, OVER, 0, 40);
    beats(result.current, 125, 41, 50); // a 10-second dip
    beats(result.current, OVER, 51, 60);
    expect(spoken).toHaveLength(1);

    const fresh = mountCues();
    beats(fresh.result.current, OVER, 0, 40);
    beats(fresh.result.current, 125, 41, 56); // back at easy for 15 s
    beats(fresh.result.current, OVER, 57, 100);
    expect(spoken).toHaveLength(1); // the first hook's cue only
  });

  it("spaces the cues 60 then 120 seconds after the first, three at most", () => {
    const { result } = mountCues();
    beats(result.current, OVER, 0, 60);
    expect(spoken).toHaveLength(1);
    beats(result.current, OVER, 61, 120);
    expect(spoken).toHaveLength(1);
    beats(result.current, OVER, 121, 121);
    expect(spoken).toHaveLength(2);
    beats(result.current, OVER, 122, 241);
    expect(spoken).toHaveLength(2);
    beats(result.current, OVER, 242, 1_800);
    expect(spoken).toHaveLength(3);
  });

  it("restarts the minute after a gap in readings", () => {
    const { result } = mountCues();
    beats(result.current, OVER, 0, 50);
    // No reading from 51 to 80 s: a lost strap, then back.
    beats(result.current, OVER, 81, 140);
    expect(spoken).toEqual([]);
    beats(result.current, OVER, 141, 141);
    expect(spoken).toHaveLength(1);
  });

  it("shares one budget with the pace cue", () => {
    const { result } = mountCues();
    beats(result.current, OVER, 0, 60);
    // Heart rate drops out; the pace cue carries on in the same stretch.
    for (let t = 61; t <= 1_200; t += 5) {
      act(() => {
        result.current.checkEasyCeiling(330, 360, t);
      });
    }
    expect(spoken).toHaveLength(3);
  });

  it("is quiet when pace alerts are off or the max is unknown", () => {
    const off = renderHook(() =>
      useAudioCues(true, "every_km", { paceAlerts: false })
    );
    beats(off.result.current, OVER, 0, 300);
    const { result } = mountCues();
    for (let t = 0; t <= 300; t += 1) {
      act(() => {
        result.current.checkEasyHeartRate(OVER, 0, t);
      });
    }
    expect(spoken).toEqual([]);
  });

  it("queues simultaneous milestone cues without calling cancel to truncate the first cue", () => {
    const { result } = mountCues("every_km");
    act(() => {
      result.current.checkDistanceCue(1000, 300);
      result.current.checkHalfway(1000, 2000);
    });
    expect(spoken).toHaveLength(2);
    expect(window.speechSynthesis.cancel).not.toHaveBeenCalled();
  });
});

describe("useAudioCues — live ghost voice cues (Run32 step 2)", () => {
  it("appends the live ghost gap on whole kilometres, not on 500 m half-markers", () => {
    const { result } = mountCues("every_500m");
    act(() => {
      result.current.checkDistanceCue(500, 150, {
        gapSec: -9,
        choice: "best",
      });
    });
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).not.toMatch(/ahead|behind|level/i);

    act(() => {
      result.current.checkDistanceCue(1000, 300, {
        gapSec: -9,
        choice: "best",
      });
    });
    expect(spoken).toHaveLength(2);
    expect(spoken[1]).toContain("9 seconds ahead of your best.");
  });

  it("omits the ghost clause when off route (null ghost)", () => {
    const { result } = mountCues("every_km");
    act(() => {
      result.current.checkDistanceCue(1000, 300, null);
    });
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).not.toMatch(/ahead|behind|level/i);
  });

  it("speaks a standalone ghost cue each whole kilometre when cadence is every_5min, and stays quiet when muted", () => {
    const { result } = renderHook(() => useAudioCues(true, "every_5min"));
    act(() => {
      result.current.checkGhostKmCue(800, {
        gapSec: 12,
        choice: "last",
      });
    });
    expect(spoken).toEqual([]);

    act(() => {
      result.current.checkGhostKmCue(1050, {
        gapSec: 12,
        choice: "last",
      });
      // Repeated poll within the same kilometre does not re-speak.
      result.current.checkGhostKmCue(1400, {
        gapSec: 15,
        choice: "last",
      });
    });
    expect(spoken).toEqual(["1 kilometre. 12 seconds behind last time."]);

    act(() => {
      result.current.reset();
      result.current.checkGhostKmCue(1020, {
        gapSec: 0,
        choice: "best",
      });
    });
    expect(spoken).toEqual([
      "1 kilometre. 12 seconds behind last time.",
      "1 kilometre. Level with your best.",
    ]);

    spoken = [];
    const muted = renderHook(() => useAudioCues(false, "every_5min"));
    act(() => {
      muted.result.current.checkGhostKmCue(1000, {
        gapSec: -8,
        choice: "best",
      });
    });
    expect(spoken).toEqual([]);
  });
});
