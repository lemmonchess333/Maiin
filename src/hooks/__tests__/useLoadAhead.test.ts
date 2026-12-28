import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import { useLoadAhead } from "../useLoadAhead";

describe("useLoadAhead", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(async () => {
    await restoreRealTimers();
  });

  it("waits for the screen to settle, then loads one after another", async () => {
    let finishFirst = () => {};
    const first = vi.fn(
      () => new Promise<void>((resolve) => (finishFirst = resolve))
    );
    const second = vi.fn(async () => {});
    const loaders = [first, second];
    renderHook(() => useLoadAhead(loaders));

    await vi.advanceTimersByTimeAsync(500);
    expect(first).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    finishFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("goes on past a piece that fails", async () => {
    const second = vi.fn(async () => {});
    const loaders = [() => Promise.reject(new Error("offline")), second];
    renderHook(() => useLoadAhead(loaders));
    await vi.advanceTimersByTimeAsync(2000);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("loads nothing for a screen left early or not ready", async () => {
    const load = vi.fn(async () => {});
    const loaders = [load];
    const left = renderHook(() => useLoadAhead(loaders));
    left.unmount();
    renderHook(() => useLoadAhead(loaders, false));
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).not.toHaveBeenCalled();
  });
});
