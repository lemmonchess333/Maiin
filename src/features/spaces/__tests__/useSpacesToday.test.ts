/**
 * Who shared a session today in each joined Space, and its week, as the
 * Feed's cards read them (`useSpacesToday`), on the one Firestore fake
 * (ADR-0009). Rows and posts are seeded as functions/lib/spaceFeed.js and
 * postActivity write them.
 *
 * What these pin: only a post still public counts; nobody blocked either
 * way, and nothing the viewer hid; the day starts at the viewer's midnight;
 * what a visit reads, and that a look round the tabs reads nothing again;
 * and that a read that fails says nothing rather than something untrue.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const authState = vi.hoisted(() => ({ uid: "me" }));
vi.mock("@/lib/auth", () => ({ useUid: () => authState.uid }));
const captureError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorReporting", () => ({ captureError }));
const clock = vi.hoisted(() => ({ day: "" }));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => clock.day,
}));

import { Timestamp } from "firebase/firestore";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { __resetFeedSnapshotsForTests } from "@/lib/feedSnapshots";
import { KEPT_READ_MS } from "@/lib/keptRead";
import {
  failNextFirestore,
  readLog,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { SPACE_TODAY_ROWS, useSpacesToday } from "../useSpacesToday";

/** Minutes past the viewer's midnight, today: later is newer. */
const today = (minutes: number) =>
  Timestamp.fromMillis(
    parseLocalDate(localDateString()).getTime() + minutes * 60_000
  );

const post = (
  id: string,
  authorId: string,
  at: number,
  visibility = "public"
) => ({
  [`activities/${id}`]: {
    authorId,
    authorName: authorId,
    type: "run",
    visibility,
    distance: 5000,
    createdAt: today(at),
  },
});
const row = (space: string, id: string, authorId: string, at: number) => ({
  [`spaces/${space}/sessions/${id}`]: {
    activityId: id,
    authorId,
    createdAt: today(at),
  },
});
const shared = (space: string, id: string, authorId: string, at: number) => ({
  ...post(id, authorId, at),
  ...row(space, id, authorId, at),
});

const NOBODY = new Set<string>();
const view = (
  spaceIds: string[],
  lists: { blocked?: Set<string>; hidden?: Set<string> } = {}
) =>
  renderHook(
    (props: { enabled: boolean; blocked: Set<string> }) =>
      useSpacesToday(props.enabled, spaceIds, {
        blocked: props.blocked,
        hidden: lists.hidden ?? NOBODY,
      }),
    { initialProps: { enabled: true, blocked: lists.blocked ?? NOBODY } }
  );
type View = ReturnType<typeof view>;
const loaded = ({ result }: View) =>
  waitFor(() => expect(result.current.loaded).toBe(true));
const ids = ({ result }: View, space = "runners") =>
  result.current.today[space]?.sessions.map((s) => s.activityId);

beforeEach(() => {
  resetFirestore();
  __resetFeedSnapshotsForTests();
  captureError.mockReset();
  authState.uid = "me";
  clock.day = localDateString();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  expect(unfiredFailures()).toEqual([]);
});

describe("what counts", () => {
  it("today's public sessions, newest first, and none from before midnight", async () => {
    seedFirestore({
      ...shared("runners", "first", "ana", 5),
      ...shared("runners", "second", "ben", 9),
      ...shared("runners", "yesterday", "cat", -1),
    });
    const v = view(["runners"]);
    await loaded(v);
    expect(ids(v)).toEqual(["second", "first"]);
    expect(v.result.current.today.runners.more).toBe(false);
  });

  it("not a post made private since, one taken down, or one the rules refuse", async () => {
    seedFirestore({
      ...shared("runners", "open", "ana", 1),
      ...post("followers", "ben", 2, "followers"),
      ...row("runners", "followers", "ben", 2),
      ...row("runners", "deleted", "cat", 3),
      ...shared("runners", "dans", "dan", 4),
    });
    failNextFirestore("getDoc", {
      path: "activities/dans",
      code: "permission-denied",
    });
    const v = view(["runners"]);
    await loaded(v);
    expect(ids(v)).toEqual(["open"]);
    expect(captureError).not.toHaveBeenCalled();
  });

  it("nobody blocked either way, at once when blocked here, and no post the viewer hid", async () => {
    seedFirestore({
      ...shared("runners", "anas", "ana", 1),
      ...shared("runners", "carls", "carl", 2),
      ...shared("runners", "hidden", "ben", 3),
    });
    const v = view(["runners"], { hidden: new Set(["hidden"]) });
    await loaded(v);
    expect(ids(v)).toEqual(["carls", "anas"]);
    v.rerender({ enabled: true, blocked: new Set(["carl"]) });
    expect(ids(v)).toEqual(["anas"]);
  });

  it("says when the page was full", async () => {
    seedFirestore(
      Object.assign(
        {},
        ...Array.from({ length: SPACE_TODAY_ROWS + 2 }, (_, i) =>
          shared("runners", `s${i}`, `u${i}`, i)
        )
      )
    );
    const v = view(["runners"]);
    await loaded(v);
    expect(ids(v)).toHaveLength(SPACE_TODAY_ROWS);
    expect(v.result.current.today.runners.more).toBe(true);
  });

  it("each Space's week, and none while too few trained for one", async () => {
    const week = localWeekKey();
    seedFirestore({
      [`spaces/runners/weeks/${week}`]: {
        members: 38,
        sessions: 127,
        meters: 412_000,
      },
      [`spaces/lifters/weeks/${week}`]: { quiet: true },
    });
    const v = view(["runners", "lifters"]);
    await loaded(v);
    expect(v.result.current.today.runners.week?.members).toBe(38);
    expect(v.result.current.today.lifters.week).toBeNull();
  });
});

describe("what a visit reads", () => {
  it("nothing until the tab is open", async () => {
    const v = renderHook(() =>
      useSpacesToday(false, ["runners"], { blocked: NOBODY, hidden: NOBODY })
    );
    await act(async () => {});
    expect(readLog()).toEqual([]);
    expect(v.result.current.loaded).toBe(false);
  });

  it("one page of rows, one week and its posts a Space, a post in two Spaces once", async () => {
    seedFirestore({
      ...shared("runners", "both", "ana", 1),
      ...row("lifters", "both", "ana", 1),
    });
    const v = view(["runners", "lifters"]);
    await loaded(v);
    expect(ids(v, "lifters")).toEqual(["both"]);
    const week = localWeekKey();
    expect(
      readLog()
        .map((r) => r.path)
        .sort()
    ).toEqual([
      "activities/both",
      "spaces/lifters/sessions",
      `spaces/lifters/weeks/${week}`,
      "spaces/runners/sessions",
      `spaces/runners/weeks/${week}`,
    ]);
  });

  it("nothing again for a look round the tabs, and the day again after five minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    seedFirestore(shared("runners", "a", "ana", 1));
    const v = view(["runners"]);
    await loaded(v);
    const before = readLog().length;
    v.rerender({ enabled: false, blocked: NOBODY });
    v.rerender({ enabled: true, blocked: NOBODY });
    await act(async () => {});
    expect(readLog()).toHaveLength(before);

    // Coming back to Social shows that read at once, and asks nothing.
    v.unmount();
    const back = view(["runners"]);
    expect(ids(back)).toEqual(["a"]);
    await act(async () => {});
    expect(readLog()).toHaveLength(before);

    vi.setSystemTime(Date.now() + KEPT_READ_MS);
    back.rerender({ enabled: false, blocked: NOBODY });
    back.rerender({ enabled: true, blocked: NOBODY });
    await waitFor(() => expect(readLog().length).toBeGreaterThan(before));
  });

  it("again when asked, showing what was shared since", async () => {
    seedFirestore(shared("runners", "a", "ana", 1));
    const v = view(["runners"]);
    await loaded(v);
    seedFirestore(shared("runners", "b", "ben", 2));
    await act(() => v.result.current.refresh());
    expect(ids(v)).toEqual(["b", "a"]);
  });
});

describe("whose and which day", () => {
  it("another account starts from nothing", async () => {
    seedFirestore(shared("runners", "a", "ana", 1));
    const v = view(["runners"]);
    await loaded(v);
    authState.uid = "other";
    v.rerender({ enabled: true, blocked: NOBODY });
    expect(v.result.current.loaded).toBe(false);
    expect(ids(v)).toBeUndefined();
    await loaded(v);
  });

  it("past midnight yesterday's people go, and the cards stay", async () => {
    seedFirestore(shared("runners", "a", "ana", 1));
    const v = view(["runners"]);
    await loaded(v);
    clock.day = localDateString(addLocalDays(parseLocalDate(clock.day), 1));
    v.rerender({ enabled: true, blocked: NOBODY });
    expect(v.result.current.loaded).toBe(true);
    expect(ids(v)).toBeUndefined();
    await waitFor(() => expect(ids(v)).toEqual([]));
  });
});

describe("a read that fails", () => {
  it("leaves that Space's line out, keeps the others, and is reported once", async () => {
    seedFirestore({
      ...shared("runners", "a", "ana", 1),
      ...shared("lifters", "b", "ben", 1),
    });
    failNextFirestore("getDocs", { path: "spaces/runners/sessions" });
    failNextFirestore("getDoc", {
      path: `spaces/runners/weeks/${localWeekKey()}`,
    });
    const v = view(["runners", "lifters"]);
    await loaded(v);
    expect(ids(v)).toEqual([]);
    expect(ids(v, "lifters")).toEqual(["b"]);
    expect(captureError).toHaveBeenCalledTimes(1);

    // It is not kept as an answer: the next look asks again.
    v.rerender({ enabled: false, blocked: NOBODY });
    v.rerender({ enabled: true, blocked: NOBODY });
    await waitFor(() => expect(ids(v)).toEqual(["a"]));
  });

  it("keeps what an earlier read today found", async () => {
    seedFirestore(shared("runners", "a", "ana", 1));
    const v = view(["runners"]);
    await loaded(v);
    failNextFirestore("getDocs", { path: "spaces/runners/sessions" });
    await act(() => v.result.current.refresh());
    expect(ids(v)).toEqual(["a"]);
  });
});
