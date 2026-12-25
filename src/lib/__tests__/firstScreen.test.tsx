// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

let screen: typeof import("../firstScreen");
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  screen = await import("../firstScreen");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("holds nothing back unless the launch asked for it", () => {
  const { result } = renderHook(() => screen.useFirstScreenReady());
  expect(result.current).toBe(true);
});

it("waits for Home, then never again", () => {
  screen.holdForFirstScreen();
  const { result } = renderHook(() => screen.useFirstScreenReady());
  expect(result.current).toBe(false);
  act(() => screen.firstScreenReady());
  expect(result.current).toBe(true);
  // Coming back to Home, or signing in as someone else, waits for nothing.
  const later = renderHook(() => screen.useFirstScreenReady());
  expect(later.result.current).toBe(true);
});

it("stops waiting after three seconds for a Home that never fills", () => {
  screen.holdForFirstScreen();
  const { result } = renderHook(() => screen.useFirstScreenReady());
  act(() => vi.advanceTimersByTime(2999));
  expect(result.current).toBe(false);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current).toBe(true);
});
