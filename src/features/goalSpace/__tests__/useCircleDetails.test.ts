import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GoalSpaceMember } from "../goalSpaceTypes";
import { useCircleDetails } from "../useCircleDetails";
import type { CircleDetail } from "../useGoalSpaces";

const member = (uid: string, planned = 1): GoalSpaceMember => ({
  uid,
  displayName: uid,
  photoURL: null,
  role: "member",
  joinedAt: 1,
  week: {
    weekKey: "2026-12-28",
    lifts: [0, 0, 0, 0, 0, 0, 0],
    runs: [0, 0, 0, 0, 0, 0, 0],
    planned,
  },
});
const detail = (...members: GoalSpaceMember[]): CircleDetail => ({
  members,
  events: [],
  meetups: [],
});

type Read = CircleDetail | "left" | null;
/** A Circle whose reads land when the test says. */
function slowReads() {
  const waiting: ((value: Read) => void)[] = [];
  const loadDetail = vi.fn(
    () => new Promise<Read>((resolve) => waiting.push(resolve))
  );
  return {
    loadDetail,
    land: (i: number, value: Read) => act(async () => waiting[i](value)),
  };
}
const noRefresh = vi.fn(async () => null);

describe("useCircleDetails", () => {
  it("reads the eager Circles at once, each once, and no other until asked", async () => {
    const loadDetail = vi.fn(async () => detail(member("me")) as Read);
    const { result, rerender } = renderHook(
      ({ eager }) =>
        useCircleDetails({
          uid: "me",
          eager,
          loadDetail,
          refreshWeeks: noRefresh,
        }),
      { initialProps: { eager: ["a", "b"] } }
    );
    await act(async () => {});
    // The same Circles in another order are not read again.
    rerender({ eager: ["b", "a"] });
    await act(async () => {});
    expect(loadDetail.mock.calls.flat().sort()).toEqual(["a", "b"]);
    expect(result.current.read("a")?.detail?.members).toHaveLength(1);
    expect(result.current.read("c")).toBeUndefined();
    await act(async () => void (await result.current.reread("c")));
    expect(result.current.read("c")?.detail).not.toBeNull();
  });

  it("drops a read that lands after a newer one, or after a change made since", async () => {
    const { loadDetail, land } = slowReads();
    const { result } = renderHook(() =>
      useCircleDetails({
        uid: "me",
        eager: ["a"],
        loadDetail,
        refreshWeeks: noRefresh,
      })
    );
    await land(0, detail(member("me", 1)));
    act(() => void result.current.reread("a"));
    act(() =>
      result.current.patch("a", (held) => ({
        ...held,
        members: [member("me", 9)],
      }))
    );
    // It was asked before the tap, so it does not know of it.
    await land(1, detail(member("me", 1)));
    expect(result.current.read("a")?.detail?.members[0].week?.planned).toBe(9);

    act(() => void result.current.reread("a"));
    act(() => void result.current.reread("a"));
    await land(3, detail(member("me", 3)));
    await land(2, detail(member("me", 2)));
    expect(result.current.read("a")?.detail?.members[0].week?.planned).toBe(3);
  });

  it("keeps what is on show when a later read fails, and lets go of a Circle left", async () => {
    const answers: Read[] = [detail(member("me")), null, "left"];
    const loadDetail = vi.fn(async () => answers.shift()!);
    const { result } = renderHook(() =>
      useCircleDetails({
        uid: "me",
        eager: ["a"],
        loadDetail,
        refreshWeeks: noRefresh,
      })
    );
    await act(async () => {});
    await act(async () => void (await result.current.reread("a")));
    expect(result.current.read("a")?.detail?.members).toHaveLength(1);
    let said: Read | undefined;
    await act(async () => {
      said = await result.current.reread("a");
    });
    expect(said).toBe("left");
    expect(result.current.read("a")?.detail).toBeNull();
  });

  it("takes only the weeks from a refresh, so a status set meanwhile stays", async () => {
    let bring: (members: GoalSpaceMember[] | null) => void = () => {};
    const refreshWeeks = vi.fn(
      () =>
        new Promise<GoalSpaceMember[] | null>((resolve) => {
          bring = resolve;
        })
    );
    const loadDetail = async () => detail(member("me"), member("sam"));
    const { result } = renderHook(() =>
      useCircleDetails({
        uid: "me",
        eager: ["a"],
        loadDetail,
        refreshWeeks,
      })
    );
    await act(async () => {});
    const status = { weekKey: "2026-12-28", value: "push" as const, at: 1 };
    act(() =>
      result.current.patch("a", (held) => ({
        ...held,
        members: held.members.map((m) =>
          m.uid === "me" ? { ...m, status } : m
        ),
      }))
    );
    await act(async () => bring([member("me", 5), member("sam", 6)]));
    const members = result.current.read("a")!.detail!.members;
    expect(members.map((m) => m.week?.planned)).toEqual([5, 6]);
    expect(members[0].status).toEqual(status);
  });
});
