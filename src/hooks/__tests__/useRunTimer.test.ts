import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useRunTimer } from "../useRunTimer";

describe("useRunTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recovers wall-clock time when background suspension skips every interval", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    const started = Date.now();
    vi.setSystemTime(started + 90_000);
    expect(result.current.elapsed).toBe(0);
    act(() => result.current.recalcNow());
    expect(result.current.elapsed).toBe(90);
  });

  it("starts at zero", () => {
    const { result } = renderHook(() => useRunTimer());
    expect(result.current.elapsed).toBe(0);
    expect(result.current.isRunning).toBe(false);
  });

  it("starts and tracks elapsed time", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    expect(result.current.isRunning).toBe(true);

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.elapsed).toBeGreaterThanOrEqual(2);
  });

  it("pauses and resumes", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(2000);
    act(() => result.current.pause());
    expect(result.current.isRunning).toBe(false);

    const pausedElapsed = result.current.elapsed;
    vi.advanceTimersByTime(5000);
    expect(result.current.elapsed).toBe(pausedElapsed);

    act(() => result.current.resume());
    expect(result.current.isRunning).toBe(true);
  });

  it("resets to zero", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(3000);
    act(() => result.current.reset());
    expect(result.current.elapsed).toBe(0);
    expect(result.current.isRunning).toBe(false);
  });

  /* Run25 call 2: a GPS run's clock starts on its first good fix, which
     the page acts on a moment after the fix was taken. The clock counts
     from the fix, so every other clock started on it agrees. */
  it("starts from a past instant when given one", () => {
    const { result } = renderHook(() => useRunTimer());
    const now = Date.now();
    act(() => result.current.start(now - 800));
    expect(result.current.getAccumulatedSeconds()).toBeCloseTo(0.8, 5);
    vi.setSystemTime(now + 10_000);
    act(() => result.current.recalcNow());
    expect(result.current.elapsed).toBe(10);
  });

  it("never starts from later than now", () => {
    const { result } = renderHook(() => useRunTimer());
    const now = Date.now();
    act(() => result.current.start(now + 5_000));
    expect(result.current.getAccumulatedSeconds()).toBe(0);
  });

  it("does not start again while running, which would drop unbanked time", () => {
    const { result } = renderHook(() => useRunTimer());
    const now = Date.now();
    act(() => result.current.start());
    vi.setSystemTime(now + 4_000);
    act(() => result.current.start());
    expect(result.current.getAccumulatedSeconds()).toBe(4);
  });

  it("formatTime formats correctly", () => {
    const { result } = renderHook(() => useRunTimer());
    expect(result.current.formatTime(0)).toBe("0:00");
    expect(result.current.formatTime(65)).toBe("1:05");
    expect(result.current.formatTime(3661)).toBe("1:01:01");
    expect(result.current.formatTime(7200)).toBe("2:00:00");
  });

  it("recalcNow forces immediate elapsed update while running", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());

    // Advance time but don't let setInterval fire
    vi.advanceTimersByTime(5500);

    // Force recalc — should immediately update elapsed
    act(() => result.current.recalcNow());
    expect(result.current.elapsed).toBeGreaterThanOrEqual(5);
  });

  it("recalcNow adds nothing while paused", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(3000);
    act(() => result.current.pause());

    const pausedElapsed = result.current.elapsed;
    vi.advanceTimersByTime(10000);
    act(() => result.current.recalcNow());

    // The time paused is not the run's.
    expect(result.current.elapsed).toBe(pausedElapsed);
  });

  /* Audit H1: auto-pause stops the clock from a GPS point, which the
     phone's background watcher delivers with the screen locked while the
     page's one-second interval is held back. The second drawn is then the
     last one ticked, minutes behind the clock, and the finish, the cues,
     the steps and the End dialog's too-short check all read it. */
  describe("with the screen locked, ticks held back", () => {
    it("a pause shows the time it banked, not the last second ticked", () => {
      const { result } = renderHook(() => useRunTimer());
      const started = Date.now();
      act(() => result.current.start());
      act(() => {
        vi.advanceTimersByTime(15_000);
      });
      expect(result.current.elapsed).toBe(15);
      // 25 minutes locked: no tick reaches the page.
      vi.setSystemTime(started + 1_515_000);
      act(() => result.current.pause());
      expect(result.current.getAccumulatedSeconds()).toBe(1515);
      expect(result.current.elapsed).toBe(1515);
    });

    it("back on the screen, recalcNow while paused draws the banked time", () => {
      const { result } = renderHook(() => useRunTimer());
      const started = Date.now();
      act(() => result.current.start());
      act(() => {
        vi.advanceTimersByTime(15_000);
      });
      vi.setSystemTime(started + 1_515_000);
      act(() => result.current.pause());
      vi.setSystemTime(started + 1_600_000);
      act(() => result.current.recalcNow());
      expect(result.current.elapsed).toBe(1515);
    });

    it("read straight after a pause, before a render, counts the run once", () => {
      const { result } = renderHook(() => useRunTimer());
      const started = Date.now();
      act(() => result.current.start());
      vi.setSystemTime(started + 600_000);
      let read = 0;
      act(() => {
        // Auto-pause, then the finish, on one GPS point: no render between.
        result.current.pause();
        read = result.current.getAccumulatedSeconds();
      });
      expect(read).toBe(600);
    });

    it("recalcNow straight after a resume, before a render, reads the running clock", () => {
      const { result } = renderHook(() => useRunTimer());
      act(() =>
        result.current.rehydrate({ accumulatedSeconds: 600, isRunning: false })
      );
      const resumed = Date.now();
      act(() => {
        result.current.resume();
        vi.setSystemTime(resumed + 30_000);
        result.current.recalcNow();
      });
      expect(result.current.elapsed).toBe(630);
    });
  });

  /* ── Phase B3 ─────────────────────────────────────────────────
     rehydrate + getAccumulatedSeconds are the two persistence
     primitives. The tests below pin their contract — the run-
     resume flow depends on:
       - rehydrate restoring accumulatedSeconds + isRunning, with
         elapsed updating before the next interval tick
       - getAccumulatedSeconds returning live (running) or frozen
         (paused) seconds without flooring
  */
  it("rehydrate restores elapsed and isRunning=true", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 120, isRunning: true })
    );
    expect(result.current.elapsed).toBe(120);
    expect(result.current.isRunning).toBe(true);
  });

  it("rehydrate restores elapsed and isRunning=false", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 75, isRunning: false })
    );
    expect(result.current.elapsed).toBe(75);
    expect(result.current.isRunning).toBe(false);
  });

  it("rehydrate then advance — elapsed climbs from the restored base while running", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 100, isRunning: true })
    );
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    // The setInterval inside the hook should have ticked; elapsed
    // climbs above the restored base.
    expect(result.current.elapsed).toBeGreaterThanOrEqual(102);
  });

  it("rehydrate then advance — elapsed stays at the restored base while paused", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 50, isRunning: false })
    );
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.elapsed).toBe(50);
  });

  it("getAccumulatedSeconds returns the frozen value when paused", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(3000);
    act(() => result.current.pause());
    const acc = result.current.getAccumulatedSeconds();
    // Should equal the frozen accumulated seconds — within rounding.
    expect(acc).toBeGreaterThanOrEqual(2.9);
    expect(acc).toBeLessThanOrEqual(3.1);
  });

  it("getAccumulatedSeconds returns the live value while running", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(4500);
    const acc = result.current.getAccumulatedSeconds();
    // Running: returns accumulatedRef + (Date.now() - startTimeRef).
    // Real-time tracking — flooring isn't applied here so we expect
    // a value close to 4.5s.
    expect(acc).toBeGreaterThanOrEqual(4.3);
    expect(acc).toBeLessThanOrEqual(4.7);
  });

  it("a second pause banks nothing more", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(10_000);
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(10);

    // Auto-pause and the Pause button can both reach the timer.
    vi.advanceTimersByTime(40_000);
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(10);
    expect(result.current.isRunning).toBe(false);
  });

  it("a pause before any start banks nothing", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(0);
  });

  it("a resume while running keeps the time not yet banked", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() => result.current.start());
    vi.advanceTimersByTime(20_000);
    act(() => result.current.resume());
    vi.advanceTimersByTime(5_000);
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(25);
  });

  it("a pause after a restored paused run banks nothing", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 600, isRunning: false })
    );
    vi.advanceTimersByTime(30_000);
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(600);
  });

  it("a restored running run pauses once, with the time since it was restored", () => {
    const { result } = renderHook(() => useRunTimer());
    act(() =>
      result.current.rehydrate({ accumulatedSeconds: 600, isRunning: true })
    );
    vi.advanceTimersByTime(30_000);
    act(() => result.current.pause());
    act(() => result.current.pause());
    expect(result.current.getAccumulatedSeconds()).toBe(630);
  });

  it("accumulates time correctly across pause/resume cycles", () => {
    const { result } = renderHook(() => useRunTimer());

    // Run for 3s
    act(() => result.current.start());
    vi.advanceTimersByTime(3000);
    act(() => {
      vi.advanceTimersByTime(0);
    }); // flush interval

    // Pause for 5s
    act(() => result.current.pause());
    const afterFirstRun = result.current.elapsed;
    vi.advanceTimersByTime(5000);

    // Resume for 2s
    act(() => result.current.resume());
    vi.advanceTimersByTime(2000);
    act(() => result.current.recalcNow());

    // Should be ~5s total (3 + 2), not 10 (3 + 5 + 2)
    expect(result.current.elapsed).toBeGreaterThanOrEqual(afterFirstRun + 1);
    expect(result.current.elapsed).toBeLessThanOrEqual(afterFirstRun + 3);
  });
});
