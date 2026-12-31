import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deferReads,
  failNextFirestore,
  readLog,
  readsAt,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import {
  invalidateSpacesDirectory,
  useSpacesDirectory,
} from "../useSpacesDirectory";
import type { RaceBrowseFilters } from "../raceBrowse";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const session = vi.hoisted(() => ({ uid: "a", overrides: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => session.uid }));
vi.mock("@/lib/dateHelpers", () => ({ localDateString: () => "2026-09-14" }));
vi.mock("../raceEventOverrides", async (original) => ({
  ...(await original<typeof import("../raceEventOverrides")>()),
  useRaceEventOverrides: () => session.overrides,
}));

/** Every Space an account is in is one query over the `members` rows. */
const MEMBERSHIPS = "members";

describe("directory membership reads", () => {
  beforeEach(() => {
    resetFirestore();
    session.uid = "a";
  });
  it("loads only visible races, reuses interest reads across filters, and refreshes memberships", async () => {
    seedFirestore({
      "spaces/runners/members/a": { uid: "a" },
      "spaces/chicago-marathon/members/a": { uid: "a" },
    });
    const { result, rerender } = renderHook(
      ({ filters }) => useSpacesDirectory(true, filters),
      {
        initialProps: {
          filters: { country: "GB", distance: "marathon" } as RaceBrowseFilters,
        },
      }
    );
    await waitFor(() =>
      expect(
        result.current.entries.find((e) => e.def.id === "runners")?.joined
      ).toBe(true)
    );
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    const interestReads = readsAt("spaces/runners/members").length;
    expect(interestReads).toBe(1);
    rerender({ filters: { country: "US", distance: "marathon" } });
    expect(
      result.current.entries
        .filter((e) => e.def.kind === "race")
        .every((e) => e.def.event?.countryCode === "US")
    ).toBe(true);
    await waitFor(() =>
      expect(
        result.current.entries.find((e) => e.def.id === "chicago-marathon")
          ?.joined
      ).toBe(true)
    );
    expect(readsAt("spaces/runners/members")).toHaveLength(interestReads);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    expect(
      readLog().filter((r) => r.op === "getDocs" && r.path.includes("marathon"))
    ).toHaveLength(0);
    seedFirestore({ "spaces/boston-marathon/members/a": { uid: "a" } });
    act(() => result.current.refresh());
    await waitFor(() =>
      expect(
        result.current.entries.find((e) => e.def.id === "boston-marathon")
          ?.joined
      ).toBe(true)
    );
  });
  it("hands back the same list until something changes", async () => {
    // Callers key effects on this list. A new array every render made
    // People's suggestions refetch every render, which never stopped.
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    const { result, rerender } = renderHook(() => useSpacesDirectory(true));
    await waitFor(() =>
      expect(
        result.current.entries.find((e) => e.def.id === "runners")?.joined
      ).toBe(true)
    );
    const settled = result.current.entries;
    rerender();
    expect(result.current.entries).toBe(settled);
  });
  it("is ready only once this account's memberships have answered", async () => {
    // People waits on this before asking for suggestions. Ready too early
    // and it asks without the joined spaces, then again with them.
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    deferReads();
    const { result } = renderHook(() => useSpacesDirectory(true));
    expect(result.current.ready).toBe(false);
    resumeReads();
    await act(async () => {
      releaseAllReads();
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(
      result.current.entries.find((e) => e.def.id === "runners")?.joined
    ).toBe(true);

    // A refresh asks again, and is not ready until that answers.
    deferReads();
    act(() => result.current.refresh());
    expect(result.current.ready).toBe(false);
    resumeReads();
    await act(async () => {
      releaseAllReads();
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
  });
  it("late account-A reads cannot mark account B as joined", async () => {
    seedFirestore({ "spaces/boston-marathon/members/a": { uid: "a" } });
    deferReads();
    const { result, rerender } = renderHook(() =>
      useSpacesDirectory(true, { country: "US", distance: "marathon" })
    );
    session.uid = "b";
    resumeReads();
    rerender();
    await waitFor(() =>
      expect(
        result.current.entries.find((e) => e.def.id === "runners")?.memberCount
      ).toBe(0)
    );
    await act(async () => {
      releaseAllReads();
    });
    expect(result.current.entries.every((e) => !e.joined)).toBe(true);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(2);
  });
  /* A read per Space was forty-nine on Together's first draw, and the
     circles and challenges under the row waited behind them. */
  it("asks once for every Space, and does not take a circle for one", async () => {
    seedFirestore({
      "spaces/runners/members/a": { uid: "a" },
      "goalSpaces/hyrox/members/a": { uid: "a" },
      "spaces/hyrox/members/b": { uid: "b" },
    });
    const { result, unmount } = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(
      result.current.entries.filter((e) => e.joined).map((e) => e.def.id)
    ).toEqual(["runners"]);
    expect(readLog().filter((r) => r.op === "getDoc")).toHaveLength(0);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    unmount();
  });
});

describe("memberships the phone could not read", () => {
  beforeEach(() => {
    resetFirestore();
    session.uid = "a";
  });
  const joined = (r: { current: ReturnType<typeof useSpacesDirectory> }) =>
    r.current.entries.filter((e) => e.joined).map((e) => e.def.id);

  /* With no signal, a phone just signed in answers from an empty copy of its
     own, which said the account was in no Space. */
  it("are not an account in no Space, and are read again when asked", async () => {
    seedFirestore({ "goalSpaces/hyrox/members/a": { uid: "a" } });
    setSnapshotMetadata(MEMBERSHIPS, { fromCache: true });
    const { result, unmount } = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.failed).toBe(true);

    setSnapshotMetadata(MEMBERSHIPS, { fromCache: false });
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    act(() => result.current.refresh());
    await waitFor(() => expect(joined(result)).toEqual(["runners"]));
    expect(result.current.failed).toBe(false);
    unmount();
  });

  it("say so too when the read fails", async () => {
    failNextFirestore("getDocs", { path: MEMBERSHIPS, code: "unavailable" });
    const { result, unmount } = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.failed).toBe(true);
    unmount();
  });

  it("are none when the server says none, and the phone's own when it holds some", async () => {
    const none = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(none.result.current.ready).toBe(true));
    expect(none.result.current.failed).toBe(false);
    none.unmount();

    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    setSnapshotMetadata(MEMBERSHIPS, { fromCache: true });
    const held = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(held.result.current.ready).toBe(true));
    expect(joined(held.result)).toEqual(["runners"]);
    expect(held.result.current.failed).toBe(false);
    held.unmount();
  });
});

describe("copies mounted together", () => {
  /* The Feed, the Together directory and People each mount the hook, and
     all three can be open at once. */
  beforeEach(() => {
    resetFirestore();
    session.uid = "a";
  });
  const runners = (r: { current: ReturnType<typeof useSpacesDirectory> }) =>
    r.current.entries.find((e) => e.def.id === "runners");

  it("read each Space once, and read afresh once every copy has gone", async () => {
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    const feed = renderHook(() => useSpacesDirectory(true));
    const together = renderHook(() => useSpacesDirectory(true));
    const people = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => {
      expect(feed.result.current.ready).toBe(true);
      expect(together.result.current.ready).toBe(true);
      expect(people.result.current.ready).toBe(true);
    });
    expect(runners(together.result)?.joined).toBe(true);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    expect(readsAt("spaces/runners/members")).toHaveLength(1);

    feed.unmount();
    together.unmount();
    people.unmount();
    const again = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => expect(again.result.current.ready).toBe(true));
    expect(readsAt(MEMBERSHIPS)).toHaveLength(2);
    again.unmount();
  });

  it("a join reaches every mounted copy", async () => {
    const feed = renderHook(() => useSpacesDirectory(true));
    const together = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => {
      expect(feed.result.current.ready).toBe(true);
      expect(together.result.current.ready).toBe(true);
    });
    expect(runners(feed.result)?.joined).toBe(false);

    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    act(() => invalidateSpacesDirectory("a", "runners"));
    await waitFor(() => {
      expect(runners(feed.result)?.joined).toBe(true);
      expect(runners(together.result)?.joined).toBe(true);
    });
    expect(readsAt(MEMBERSHIPS)).toHaveLength(2);
    feed.unmount();
    together.unmount();
  });

  it("shares membership reads between skipCounts=true and full directory copies", async () => {
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    const feed = renderHook(() =>
      useSpacesDirectory(true, undefined, { skipCounts: true })
    );
    const together = renderHook(() => useSpacesDirectory(true));
    await waitFor(() => {
      expect(feed.result.current.ready).toBe(true);
      expect(together.result.current.ready).toBe(true);
    });
    expect(runners(feed.result)?.joined).toBe(true);
    expect(runners(together.result)?.joined).toBe(true);
    expect(runners(together.result)?.memberCount).toBe(1);
    // Memberships read ONCE across both copies.
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    // Member count read ONCE (only by the full directory copy).
    expect(readsAt("spaces/runners/members")).toHaveLength(1);
    feed.unmount();
    together.unmount();
  });

  it("reads nothing while enabled is false, then loads when enabled flips true", async () => {
    seedFirestore({ "spaces/runners/members/a": { uid: "a" } });
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) =>
        useSpacesDirectory(true, undefined, { skipCounts: true, enabled }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.ready).toBe(false);
    expect(readLog()).toHaveLength(0);

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(runners(result)?.joined).toBe(true);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    unmount();
  });
});
