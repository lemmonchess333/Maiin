/**
 * Sleep and heart for readiness, which are Pro: the caller passes its Pro
 * check, and the hook reads nothing without it, nothing until Health has
 * been asked, and keeps nothing it read.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { localDateString } from "@/lib/dateHelpers";
import { scopedKey } from "@/lib/localStore";

const h = vi.hoisted(() => ({
  native: true,
  request: vi.fn(() => Promise.resolve("granted" as "granted" | "denied")),
  sleep: vi.fn(),
  averages: vi.fn(),
}));

const auth = vi.hoisted(() => ({ uid: "u1" }));
vi.mock("@/lib/auth", () => ({ useUid: () => auth.uid }));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => h.native }));
vi.mock("@/lib/healthKit", () => ({
  requestBodySignalsReadPermission: h.request,
  readSleepSamples: h.sleep,
  readDailyAverages: h.averages,
}));

import { BODY_SIGNALS_ASKED_KEY, useBodySignals } from "../useBodySignals";

const KEY = scopedKey(BODY_SIGNALS_ASKED_KEY, "u1");

beforeEach(() => {
  localStorage.clear();
  auth.uid = "u1";
  h.native = true;
  h.request.mockClear();
  h.request.mockResolvedValue("granted");
  h.sleep.mockReset();
  h.sleep.mockResolvedValue([]);
  h.averages.mockReset();
  h.averages.mockImplementation((type: string) =>
    Promise.resolve(
      type === "restingHeartRate"
        ? [{ dateKey: localDateString(new Date()), value: 61 }]
        : []
    )
  );
});

describe("useBodySignals", () => {
  it("offers to connect, and reads only once Health has been asked", async () => {
    const { result } = renderHook(() => useBodySignals(true));
    expect(result.current.canConnect).toBe(true);
    expect(result.current.signals).toBeNull();
    expect(h.sleep).not.toHaveBeenCalled();

    await act(() => result.current.connect());

    expect(h.request).toHaveBeenCalledTimes(1);
    expect(result.current.canConnect).toBe(false);
    await waitFor(() => expect(result.current.signals?.restingHr).toBe(61));
  });

  it("keeps only that Health was asked, never a reading", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = renderHook(() => useBodySignals(true));
    await waitFor(() => expect(result.current.signals?.restingHr).toBe(61));
    expect(Object.keys(localStorage)).toEqual([KEY]);
    expect(localStorage.getItem(KEY)).toBe("1");
  });

  it("keeps offering when the request did not complete", async () => {
    h.request.mockResolvedValue("denied");
    const { result } = renderHook(() => useBodySignals(true));
    await act(() => result.current.connect());
    expect(result.current.canConnect).toBe(true);
    expect(h.sleep).not.toHaveBeenCalled();
  });

  it("reads nothing and offers nothing without Pro", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = renderHook(() => useBodySignals(false));
    await act(async () => {});
    expect(h.sleep).not.toHaveBeenCalled();
    expect(result.current.signals).toBeNull();
    expect(result.current.canConnect).toBe(false);
  });

  it("offers and reads nothing on the web, which has no Apple Health", async () => {
    h.native = false;
    localStorage.setItem(KEY, "1");
    const { result } = renderHook(() => useBodySignals(true));
    await act(async () => {});
    expect(h.sleep).not.toHaveBeenCalled();
    expect(result.current.canConnect).toBe(false);
  });

  it("an answer to Apple's sheet after a switch reads nothing for the next account", async () => {
    let answer!: (status: "granted") => void;
    h.request.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const { result, rerender } = renderHook(() => useBodySignals(true));
    let connecting!: Promise<void>;
    act(() => {
      connecting = result.current.connect();
    });
    auth.uid = "u2";
    rerender();
    await act(async () => {
      answer("granted");
      await connecting;
    });
    expect(result.current.canConnect).toBe(true);
    expect(result.current.signals).toBeNull();
    expect(h.sleep).not.toHaveBeenCalled();
    // The first account did say yes on this phone.
    expect(localStorage.getItem(KEY)).toBe("1");
  });
});
