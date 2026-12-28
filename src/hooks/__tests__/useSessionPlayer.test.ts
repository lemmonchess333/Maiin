/**
 * STRUCT-SESS-02 — the segment player.
 *
 * Ports the load-bearing behaviours of the old `useIntervalWorkout`
 * machine to the data-driven walk, and adds the shapes the old machine
 * could not express (tempo blocks, strides):
 *  - idempotent start (the Run page's start effect re-fires every render;
 *    pre-guard, each re-fire silently reset a live workout to step 1);
 *  - duration segments advance on elapsed, distance segments on metres;
 *  - skip forces the same advance tick would take (one shared path);
 *  - degenerate zero-target segments can never wedge a run;
 *  - completion is terminal.
 */
import { describe, it, expect } from "vitest";
import { createElement, StrictMode, type PropsWithChildren } from "react";
import { renderHook, act } from "@testing-library/react";
import { useSessionPlayer } from "../useSessionPlayer";
import { computePlanMetadata } from "@/lib/runPlanMetadata";
import {
  segmentsFromEasyWithStrides,
  segmentsFromIntervals,
  segmentsFromTempo,
  type SessionSegment,
} from "@/lib/runSegments";

// STRUCT-SESS-03: the player anchors on the PUSHED pause-corrected
// elapsed, so tests drive time by passing it — no fake timers.

describe("useSessionPlayer", () => {
  it("restores mixed work/recovery anchors even before config segments render", () => {
    const first = renderHook(() => useSessionPlayer(intervalSegs));
    act(() => first.result.current.start());
    for (const [seconds, metres] of [
      [301, 0],
      [421, 400],
      [481, 420],
      [500, 500],
    ]) {
      act(() => first.result.current.tick(seconds, metres));
    }
    const checkpoint = first.result.current.checkpoint;
    const work = first.result.current.workPortion(500, 500);
    expect(first.result.current.current?.rep).toBe(2);
    first.unmount();
    const next = renderHook(
      ({ supplied }: { supplied: SessionSegment[] | null }) =>
        useSessionPlayer(supplied),
      { initialProps: { supplied: null as SessionSegment[] | null } }
    );
    act(() =>
      expect(
        next.result.current.restore(checkpoint, intervalSegs, 500, 500)
      ).toBe(true)
    );
    next.rerender({ supplied: intervalSegs });
    expect(next.result.current.current?.rep).toBe(2);
    expect(next.result.current.state).toMatchObject({
      phaseElapsed: 19,
      phaseDistanceCovered: 80,
    });
    expect(next.result.current.workPortion(500, 500)).toEqual(work);
    act(() => next.result.current.start());
    expect(next.result.current.current?.rep).toBe(2);
    act(() =>
      expect(
        next.result.current.restore(checkpoint, intervalSegs, 480, 500)
      ).toBe(false)
    );
    expect(next.result.current.current?.rep).toBe(2);
  });

  it("restores completed and immediately skipped segments without inventing work", () => {
    const supplied: SessionSegment[] = [
      {
        type: "hard",
        label: "Work",
        instruction: "Run",
        target: { kind: "duration", seconds: 10 },
      },
      {
        type: "recovery",
        label: "Rest",
        instruction: "Recover",
        target: { kind: "duration", seconds: 5 },
      },
    ];
    const first = renderHook(() => useSessionPlayer(supplied));
    act(() => first.result.current.start());
    act(() => first.result.current.skip(0, 0));
    act(() => first.result.current.tick(5, 10));
    const checkpoint = first.result.current.checkpoint;
    expect(checkpoint?.index).toBe(2);
    expect(checkpoint?.segmentStarts).toHaveLength(3);
    const next = renderHook(() => useSessionPlayer(supplied));
    act(() =>
      expect(next.result.current.restore(checkpoint, supplied, 5, 10)).toBe(
        true
      )
    );
    expect(next.result.current.isComplete).toBe(true);
    expect(next.result.current.workPortion(5, 10)).toEqual({
      seconds: 0,
      meters: 0,
    });
    act(() => next.result.current.start());
    expect(next.result.current.isComplete).toBe(true);
  });

  it.each([10, 20])(
    "executes the actual Easy %s template through its timed finish",
    (minutes) => {
      const decision = computePlanMetadata({
        profileRunMode: "freeform",
        todayDayIndex: 1,
        todayDate: "2026-09-07",
        runPlan: undefined,
        runDays: [],
        urlTemplateId: `easy_${minutes}`,
        urlType: null,
        displayUnit: "km",
      });
      const { result } = renderHook(() =>
        useSessionPlayer(decision.prefill.segments)
      );
      act(() => result.current.start());
      act(() => result.current.tick(minutes * 60 - 1, 500));
      expect(result.current.isComplete).toBe(false);
      expect(result.current.current?.type).toBe("easy");
      act(() => result.current.tick(minutes * 60, 500));
      expect(result.current.isComplete).toBe(true);
    }
  );

  const intervalSegs = segmentsFromIntervals(
    {
      reps: 2,
      workDistance: 400,
      restDuration: 60,
      warmupDuration: 300,
      cooldownDuration: 120,
    },
    "km"
  );

  it("start is idempotent — re-fires never reset a live session", () => {
    const { result } = renderHook(() => useSessionPlayer(intervalSegs));
    act(() => result.current.start());
    expect(result.current.state.index).toBe(0);
    // Progress into the session, then re-fire start (as the Run page does
    // on every render of an active run).
    act(() => {
      result.current.tick(301, 0);
    });
    expect(result.current.state.index).toBe(1);
    act(() => result.current.start());
    expect(result.current.state.index).toBe(1); // NOT reset
  });

  it("leaves state unchanged when a tick repeats the same totals", () => {
    const { result } = renderHook(() => useSessionPlayer(intervalSegs));
    act(() => result.current.start());
    act(() => result.current.tick(100, 250));
    const before = result.current.state;
    act(() => result.current.tick(100, 250));
    expect(result.current.state).toBe(before);
  });

  it("duration segments advance on elapsed; distance segments on metres", () => {
    const { result } = renderHook(() => useSessionPlayer(intervalSegs));
    act(() => result.current.start());
    // Warmup (300s duration): time passes, distance irrelevant.
    act(() => {
      result.current.tick(301, 500);
    });
    expect(result.current.current?.type).toBe("hard");
    // Work rep 1 (400m distance): time alone does NOT advance it…
    act(() => {
      result.current.tick(801, 700); // only 200m into the rep
    });
    expect(result.current.current?.type).toBe("hard");
    // …metres do.
    act(() => {
      result.current.tick(802, 950); // 450m into the rep
    });
    expect(result.current.current?.type).toBe("recovery");
  });

  it("walks a tempo session: warmup → block → float → block → cooldown", () => {
    const segs = segmentsFromTempo(
      {
        warmupSec: 600,
        workSecs: [1200, 1200],
        floatSec: 180,
        cooldownSec: 300,
      },
      "km",
      270
    );
    const { result } = renderHook(() => useSessionPlayer(segs));
    act(() => result.current.start());
    let elapsed = 0;
    const walk = (s: number) =>
      act(() => {
        elapsed += s + 1;
        result.current.tick(elapsed, 0);
      });
    expect(result.current.current?.type).toBe("warmup");
    walk(600);
    expect(result.current.current?.type).toBe("moderate");
    expect(result.current.current?.rep).toBe(1);
    walk(1200);
    expect(result.current.current?.label).toBe("Float");
    walk(180);
    expect(result.current.current?.rep).toBe(2);
    walk(1200);
    expect(result.current.current?.type).toBe("cooldown");
    walk(300);
    expect(result.current.isComplete).toBe(true);
  });

  it("walks a strided easy run and completes", () => {
    const segs = segmentsFromEasyWithStrides(30, { reps: 2, workSeconds: 20 });
    const { result } = renderHook(() => useSessionPlayer(segs));
    act(() => result.current.start());
    expect(result.current.current?.type).toBe("easy");
    // Skip through: easy → stride 1 → walk → stride 2 → walk → complete.
    for (let i = 0; i < segs.length; i++) {
      act(() => result.current.skip(0, 0));
    }
    expect(result.current.isComplete).toBe(true);
  });

  it("skip forces the advance tick would take, resetting the phase clock", () => {
    const { result } = renderHook(() => useSessionPlayer(intervalSegs));
    act(() => result.current.start());
    act(() => result.current.skip(50, 100)); // skip warmup at t=50s, 100m
    expect(result.current.current?.type).toBe("hard");
    // The phase odometer re-anchored at 100m: 350m total = 250m into the rep.
    act(() => {
      result.current.tick(60, 350);
    });
    expect(result.current.current?.type).toBe("hard");
    expect(Math.round(result.current.state.phaseDistanceCovered)).toBe(250);
  });

  it("zero-target segments can never wedge the walk", () => {
    const segs: SessionSegment[] = [
      {
        type: "easy",
        label: "Easy 0",
        instruction: "",
        target: { kind: "duration", seconds: 0 },
      },
      {
        type: "cooldown",
        label: "Cool-down",
        instruction: "",
        target: { kind: "duration", seconds: 60 },
      },
    ];
    const { result } = renderHook(() => useSessionPlayer(segs));
    act(() => result.current.start());
    act(() => {
      result.current.tick(1, 0);
    });
    // The zero-length segment was walked past, not stuck on.
    expect(result.current.current?.type).toBe("cooldown");
  });

  it("STRUCT-SESS-03: pause-correct — the phase clock follows the pushed timer, not wall clock", () => {
    // The old interval machine anchored on Date.now(), so pausing mid-rep
    // silently burned the rep; the old guided hook carried private pause
    // accounting to avoid exactly that. The player anchors on the pushed
    // (pause-corrected) elapsed: a pause — however long in wall time —
    // freezes the phase clock because the timer freezes.
    const segs = segmentsFromTempo(
      {
        warmupSec: 300,
        workSecs: [600],
        cooldownSec: 300,
      },
      "km"
    );
    const { result } = renderHook(() => useSessionPlayer(segs));
    act(() => result.current.start());
    act(() => result.current.tick(100, 0));
    expect(result.current.state.phaseElapsed).toBe(100);
    // Paused: the page pushes the SAME elapsed on resume, regardless of
    // how much wall time passed.
    act(() => result.current.tick(100, 0));
    expect(result.current.state.phaseElapsed).toBe(100);
    expect(result.current.current?.type).toBe("warmup");
    // Resume and cross the threshold on TIMER time.
    act(() => result.current.tick(301, 0));
    expect(result.current.current?.type).toBe("moderate");
  });

  it("no segments → inert player", () => {
    const { result } = renderHook(() => useSessionPlayer(null));
    act(() => result.current.start());
    expect(result.current.state.index).toBe(-1);
    expect(result.current.isComplete).toBe(false);
  });
});

function StrictPlayer({ children }: PropsWithChildren) {
  return createElement(StrictMode, null, children);
}

describe("useSessionPlayer under StrictMode", () => {
  const intervals = segmentsFromIntervals(
    {
      reps: 2,
      workDistance: 400,
      restDuration: 60,
      warmupDuration: 300,
      cooldownDuration: 120,
    },
    "km"
  );

  it("advances each duration and distance transition once", () => {
    const { result } = renderHook(() => useSessionPlayer(intervals), {
      wrapper: StrictPlayer,
    });
    act(() => result.current.start());
    act(() => result.current.tick(301, 500));
    expect(result.current.state.index).toBe(1);
    expect(result.current.current?.type).toBe("hard");
    act(() => result.current.tick(400, 950));
    expect(result.current.state.index).toBe(2);
    expect(result.current.current?.type).toBe("recovery");
    act(() => result.current.tick(461, 1100));
    expect(result.current.state.index).toBe(3);
    act(() => result.current.tick(500, 1550));
    expect(result.current.state.index).toBe(4);
    expect(result.current.current?.type).toBe("cooldown");
    act(() => result.current.tick(561, 1700));
    expect(result.current.state.index).toBe(4);
    expect(result.current.state.phaseElapsed).toBe(61);
    act(() => result.current.tick(620, 2000));
    expect(result.current.isComplete).toBe(true);
    expect(result.current.workPortion(620, 2000)).toEqual({
      seconds: 138,
      meters: 900,
    });
    // F3: the ground those metres were run on, for the hills in them.
    const ranges = result.current.workRanges(2000);
    expect(ranges).toHaveLength(2);
    expect(ranges.reduce((sum, [from, to]) => sum + to - from, 0)).toBe(900);
    const complete = result.current.state;
    act(() => {
      result.current.start();
      result.current.skip(700, 2200);
      result.current.tick(700, 2200);
    });
    expect(result.current.state).toBe(complete);
  });

  it("keeps skip anchors and the work portion correct across replay", () => {
    const { result } = renderHook(() => useSessionPlayer(intervals), {
      wrapper: StrictPlayer,
    });
    act(() => result.current.start());
    act(() => result.current.skip(50, 100));
    act(() => result.current.tick(60, 350));
    expect(result.current.state).toEqual({
      index: 1,
      phaseElapsed: 10,
      phaseDistanceCovered: 250,
    });
    act(() => result.current.skip(200, 500));
    expect(result.current.state.index).toBe(2);
    expect(result.current.workPortion(200, 500)).toEqual({
      seconds: 150,
      meters: 400,
    });
    act(() => result.current.skip(230, 550));
    act(() => result.current.tick(250, 700));
    expect(result.current.workPortion(250, 700)).toEqual({
      seconds: 170,
      meters: 550,
    });
    act(() => result.current.skip(300, 1000));
    expect(result.current.workPortion(400, 1300)).toEqual({
      seconds: 220,
      meters: 850,
    });
  });

  it("keeps start idempotent even before a batched tick commits", () => {
    const { result } = renderHook(() => useSessionPlayer(intervals), {
      wrapper: StrictPlayer,
    });
    act(() => {
      result.current.start();
      result.current.tick(100, 250);
      result.current.start();
    });
    expect(result.current.state).toEqual({
      index: 0,
      phaseElapsed: 100,
      phaseDistanceCovered: 250,
    });
    expect(result.current.workPortion(100, 250)).toBeNull();
  });
});

/* Phase 5a: a session is judged by its work segments, not the whole run,
   whose warm-up and cool-down read slow. The player knows where each
   segment started, so it can say what the work covered. */
describe("useSessionPlayer — the work portion", () => {
  const tempo = segmentsFromTempo(
    { warmupSec: 600, workSecs: [600, 600], floatSec: 120, cooldownSec: 300 },
    "km",
    300
  );

  /** Ticks to each total in turn, as the run page pushes them. */
  function runTo(
    player: { current: ReturnType<typeof useSessionPlayer> },
    steps: [number, number][]
  ) {
    for (const [elapsed, distance] of steps)
      act(() => player.current.tick(elapsed, distance));
  }

  it("covers the tempo blocks only: not the warm-up, the float or the cool-down", () => {
    const { result } = renderHook(() => useSessionPlayer(tempo));
    act(() => result.current.start());
    runTo(result, [
      [600, 1500], // warm-up done
      [1200, 3500], // block 1: 600 s, 2000 m
      [1320, 3800], // float
      [1920, 5800], // block 2: 600 s, 2000 m
      [2220, 6550], // cool-down
    ]);
    expect(result.current.isComplete).toBe(true);
    expect(result.current.workPortion(2220, 6550)).toEqual({
      seconds: 1200,
      meters: 4000,
    });
  });

  it("counts the block in progress up to now", () => {
    const { result } = renderHook(() => useSessionPlayer(tempo));
    act(() => result.current.start());
    runTo(result, [
      [600, 1500],
      [900, 2500],
    ]);
    expect(result.current.workPortion(900, 2500)).toEqual({
      seconds: 300,
      meters: 1000,
    });
  });

  it("has none before a work segment starts, or in a session without one", () => {
    const { result } = renderHook(() => useSessionPlayer(tempo));
    act(() => result.current.start());
    runTo(result, [[300, 750]]);
    expect(result.current.workPortion(300, 750)).toBeNull();

    const easy = renderHook(() =>
      useSessionPlayer([
        {
          type: "easy",
          label: "Easy",
          instruction: "Easy",
          target: { kind: "duration", seconds: 1200 },
        },
      ])
    );
    act(() => easy.result.current.start());
    act(() => easy.result.current.tick(1200, 3000));
    expect(easy.result.current.workPortion(1200, 3000)).toBeNull();
  });

  it("ends a skipped block where it was skipped", () => {
    const { result } = renderHook(() => useSessionPlayer(tempo));
    act(() => result.current.start());
    runTo(result, [[600, 1500]]);
    act(() => result.current.skip(700, 1800));
    expect(result.current.current?.type).toBe("recovery");
    expect(result.current.workPortion(800, 2000)).toEqual({
      seconds: 100,
      meters: 300,
    });
  });
});
