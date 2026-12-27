/**
 * A write between the server taking it and the live read telling of it: it
 * stays on screen, once, and only then.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingWrite } from "@/lib/offlineQueue";
import { restoreRealTimers } from "@/test/fakeTimers";
import { useLandingWrites } from "../useLandingWrites";

const write = (o: Partial<PendingWrite> = {}): PendingWrite => ({
  key: "q1",
  id: "oats",
  merge: false,
  data: { totalCalories: 400 },
  refused: false,
  ...o,
});
const row = (id: string) => ({ id });

interface Props {
  pending: PendingWrite[];
  rows: { id: string }[];
  scope: string | null;
}
const NOTHING: PendingWrite[] = [];
const BEFORE = [row("eggs")];
const start = (pending: PendingWrite[]) =>
  renderHook(
    (p: Props) =>
      useLandingWrites(p.pending, p.rows, p.scope).map((one) => one.key),
    { initialProps: { pending, rows: BEFORE, scope: "u1" } as Props }
  );

beforeEach(() => vi.useFakeTimers());
afterEach(restoreRealTimers);

describe("useLandingWrites", () => {
  it("keeps a new meal from its save until the list has it", () => {
    const { result, rerender } = start([write()]);
    expect(result.current).toEqual([]);
    rerender({ pending: NOTHING, rows: BEFORE, scope: "u1" });
    expect(result.current).toEqual(["q1"]);
    // Another row changing is not this one arriving.
    rerender({ pending: NOTHING, rows: [row("eggs")], scope: "u1" });
    expect(result.current).toEqual(["q1"]);
    rerender({
      pending: NOTHING,
      rows: [row("eggs"), row("oats")],
      scope: "u1",
    });
    expect(result.current).toEqual([]);
  });

  it("keeps a change until the rows are read again", () => {
    const { result, rerender } = start([write({ merge: true, id: "eggs" })]);
    rerender({ pending: NOTHING, rows: BEFORE, scope: "u1" });
    expect(result.current).toEqual(["q1"]);
    rerender({ pending: NOTHING, rows: [row("eggs")], scope: "u1" });
    expect(result.current).toEqual([]);
  });

  it("keeps nothing when the list heard first, or in the same breath", () => {
    const { result, rerender } = start([write()]);
    rerender({
      pending: NOTHING,
      rows: [row("eggs"), row("oats")],
      scope: "u1",
    });
    expect(result.current).toEqual([]);
  });

  it("keeps no change its row already holds: the list can hear first", () => {
    const change = write({ merge: true, id: "eggs", data: { cal: 90 } });
    const heard = [{ id: "eggs", cal: 90 }];
    const { result, rerender } = start([change]);
    rerender({ pending: [change], rows: heard, scope: "u1" });
    rerender({ pending: NOTHING, rows: heard, scope: "u1" });
    expect(result.current).toEqual([]);
  });

  it("lets go of one the server refused and the person discarded", () => {
    const { result, rerender } = start([write({ refused: true })]);
    rerender({ pending: NOTHING, rows: BEFORE, scope: "u1" });
    expect(result.current).toEqual([]);
  });

  it("never carries one account's write into another's list", () => {
    const { result, rerender } = start([write()]);
    rerender({ pending: NOTHING, rows: BEFORE, scope: "u2" });
    expect(result.current).toEqual([]);
  });

  it("gives up on a list that never hears", () => {
    const { result, rerender } = start([write()]);
    rerender({ pending: NOTHING, rows: BEFORE, scope: "u1" });
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current).toEqual([]);
  });
});
