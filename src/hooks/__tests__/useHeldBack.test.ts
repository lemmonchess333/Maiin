// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import { useHeldBack } from "../useHeldBack";

const held = (waiting: boolean, ready: boolean) =>
  renderHook(
    (props: { waiting: boolean; ready: boolean }) =>
      useHeldBack({ ...props, patienceMs: 1000 }),
    { initialProps: { waiting, ready } }
  );

describe("useHeldBack", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(async () => {
    await restoreRealTimers();
  });

  it("holds until the answer comes", () => {
    const { result, rerender } = held(true, false);
    expect(result.current).toBe(true);
    rerender({ waiting: true, ready: true });
    expect(result.current).toBe(false);
  });

  it("does not hold again when the same question is asked later", () => {
    const { result, rerender } = held(true, false);
    rerender({ waiting: true, ready: true });
    rerender({ waiting: true, ready: false });
    expect(result.current).toBe(false);
  });

  it("gives up on an answer that does not come", () => {
    const { result } = held(true, false);
    act(() => void vi.advanceTimersByTime(999));
    expect(result.current).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current).toBe(false);
  });

  it("counts from when this is all the screen waits for", () => {
    const { result, rerender } = held(false, false);
    act(() => void vi.advanceTimersByTime(5000));
    rerender({ waiting: true, ready: false });
    expect(result.current).toBe(true);
  });
});
