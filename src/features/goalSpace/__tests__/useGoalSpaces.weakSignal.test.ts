import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/**
 * Circles on weak signal.
 *
 * - A phone that has never read this account's Circles answers with an
 *   empty list of its own rather than failing. That is a list that could
 *   not be read, not an account in no Circle.
 * - Starting, renaming or leaving a Circle, and a new invite code, show
 *   what the server answered at once; the list is read again behind it,
 *   and only the server's own copy replaces what is shown.
 * - A meet-up, or a new Circle, is named by the phone once per draft, so
 *   trying again after a lost answer asks for the same one.
 */

const callable = vi.hoisted(() => vi.fn());
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn(
    (_functions: unknown, name: string) => (data: unknown) =>
      callable(name, data)
  ),
}));
vi.mock("firebase/firestore");

import { useGoalSpaces } from "../useGoalSpaces";
import type { MeetupPlan } from "../circleMeetups";
import {
  deferReads,
  failNextFirestore,
  pendingReads,
  rejectRead,
  releaseRead,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";

const JOURNEYS = "users/me/journeys";
const space = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  type: "race",
  title: `Circle ${id}`,
  visibility: "invite_only",
  ownerId: "me",
  memberCount: 2,
  maxMembers: 8,
  targetDate: null,
  active: true,
  createdAt: 1,
  inviteCode: "OLD1CODE",
  inviteCodeExpiresAt: 5,
  ...over,
});
const link = (id: string) => ({ [`${JOURNEYS}/${id}`]: { goalSpaceId: id } });

async function mounted() {
  const { result } = renderHook(() => useGoalSpaces("me"));
  await act(async () => {});
  return result;
}
type Hook = Awaited<ReturnType<typeof mounted>>;
const shown = (hook: Hook) => hook.current.circles.map((c) => c.space.title);

beforeEach(() => {
  resetFirestore();
  callable.mockReset();
});

describe("a list the phone could not read", () => {
  it("is not an account in no Circle, when the phone answers from an empty copy", async () => {
    setSnapshotMetadata(JOURNEYS, { fromCache: true });
    const hook = await mounted();
    expect(hook.current.circles).toEqual([]);
    expect(hook.current.loadFailed).toBe(true);

    // Retry, with the signal back.
    setSnapshotMetadata(JOURNEYS, { fromCache: false });
    seedFirestore({ ...link("c1"), "goalSpaces/c1": space("c1") });
    await act(() => hook.current.reload());
    expect(hook.current.loadFailed).toBe(false);
    expect(shown(hook)).toEqual(["Circle c1"]);
  });

  it("nor when not one of its Circles could be reached", async () => {
    seedFirestore({ ...link("c1"), "goalSpaces/c1": space("c1") });
    failNextFirestore("getDoc", {
      path: "goalSpaces/c1",
      code: "unavailable",
    });
    const hook = await mounted();
    expect(unfiredFailures()).toEqual([]);
    expect(hook.current.loadFailed).toBe(true);
  });

  it("is still none when the server says none, or its last Circle has gone", async () => {
    expect((await mounted()).current.loadFailed).toBe(false);
    seedFirestore(link("gone"));
    const hook = await mounted();
    expect(hook.current.loadFailed).toBe(false);
    expect(hook.current.circles).toEqual([]);
  });

  it("still shows the Circles the phone holds", async () => {
    seedFirestore({ ...link("c1"), "goalSpaces/c1": space("c1") });
    setSnapshotMetadata(JOURNEYS, { fromCache: true });
    const hook = await mounted();
    expect(shown(hook)).toEqual(["Circle c1"]);
    expect(hook.current.loadFailed).toBe(false);
  });
});

describe("what the server answered, shown at once", () => {
  /** One Circle listed, and every later read held. */
  async function listed() {
    seedFirestore({ ...link("c1"), "goalSpaces/c1": space("c1") });
    const hook = await mounted();
    expect(shown(hook)).toEqual(["Circle c1"]);
    deferReads();
    return hook;
  }
  /** Runs `act` to its answer while no read answers. */
  async function answered<T>(run: () => Promise<T>): Promise<T> {
    let out: { value: T } | null = null;
    await act(async () => {
      void run().then((value) => {
        out = { value };
      });
    });
    if (out === null) throw new Error("waited for the list to be read again");
    return (out as { value: T }).value;
  }

  it("a new Circle joins the list, with its code", async () => {
    const hook = await listed();
    callable.mockResolvedValue({
      data: { spaceId: "c2", inviteCode: "NEW2CODE", inviteCodeExpiresAt: 9 },
    });
    const made = await answered(() =>
      hook.current.createCircle({ type: "race", title: "Spring half" })
    );
    expect(made).toEqual({
      spaceId: "c2",
      inviteCode: "NEW2CODE",
      inviteCodeExpiresAt: 9,
    });
    expect(shown(hook)).toEqual(["Spring half", "Circle c1"]);
    expect(hook.current.circles[0]).toMatchObject({
      space: { id: "c2", ownerId: "me", memberCount: 1, active: true },
      inviteCode: "NEW2CODE",
      inviteCodeExpiresAt: 9,
    });
  });

  it("a rename, a new code and leaving each change the list", async () => {
    const hook = await listed();
    callable.mockResolvedValueOnce({ data: { title: "Autumn half" } });
    await answered(() => hook.current.renameCircle("c1", "Autumn half "));
    expect(shown(hook)).toEqual(["Autumn half"]);

    callable.mockResolvedValueOnce({
      data: { inviteCode: "NEW1CODE", inviteCodeExpiresAt: 9 },
    });
    await answered(() => hook.current.renewInviteCode("c1"));
    expect(hook.current.circles[0]).toMatchObject({
      inviteCode: "NEW1CODE",
      inviteCodeExpiresAt: 9,
    });

    callable.mockResolvedValueOnce({ data: { ok: true } });
    expect(await answered(() => hook.current.leaveCircle("c1"))).toBe(true);
    expect(hook.current.circles).toEqual([]);
    expect(hook.current.loadFailed).toBe(false);
  });

  it("is then the server's own list, once that is read", async () => {
    const hook = await listed();
    callable.mockResolvedValue({ data: { title: "Autumn half" } });
    await answered(() => hook.current.renameCircle("c1", "Autumn half"));
    expect(pendingReads()).toEqual([JOURNEYS]);
    // Someone joined meanwhile.
    seedFirestore({
      "goalSpaces/c1": space("c1", { title: "Autumn half", memberCount: 3 }),
    });
    resumeReads();
    await act(async () => {
      releaseRead(0);
    });
    expect(hook.current.circles[0].space).toMatchObject({
      title: "Autumn half",
      memberCount: 3,
    });
  });

  it.each([JOURNEYS, "goalSpaces/c1"])(
    "stays when %s can't be read again",
    async (path) => {
      const hook = await listed();
      callable.mockResolvedValue({ data: { title: "Autumn half" } });
      await answered(() => hook.current.renameCircle("c1", "Autumn half"));
      resumeReads();
      if (path !== JOURNEYS)
        failNextFirestore("getDoc", { path, code: "unavailable" });
      await act(async () => {
        if (path === JOURNEYS) rejectRead(0);
        else releaseRead(0);
      });
      expect(unfiredFailures()).toEqual([]);
      expect(shown(hook)).toEqual(["Autumn half"]);
      expect(hook.current.loadFailed).toBe(false);
    }
  );
});

describe("tried again after a lost answer", () => {
  const PLAN: MeetupPlan = {
    sport: "run",
    title: "Saturday long run",
    place: "Tooting Lido gate",
    note: null,
    paceGroups: null,
    repeat: null,
    startsAt: 1_800_000_000_000,
    timeZone: "Europe/London",
  };
  const lost = () => Object.assign(new Error("internal"), { code: "internal" });
  const sent = (field: string) =>
    callable.mock.calls.map(
      ([, data]) => (data as Record<string, unknown>)[field]
    );

  it("a plan is the same meet-up until its words change or it has landed", async () => {
    const hook = await mounted();
    callable
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce({ data: { meetupId: "stored" } })
      .mockRejectedValueOnce(lost())
      .mockResolvedValue({ data: { meetupId: "stored" } });
    const plan = (spaceId: string, over: Partial<MeetupPlan> = {}) =>
      hook.current.planMeetup(spaceId, { ...PLAN, ...over });

    expect((await plan("c1")).ok).toBe(false);
    expect(await plan("c1")).toEqual({ ok: true, meetupId: "stored" });
    await plan("c1");
    await plan("c1", { place: "Tooting Bec track" });
    await plan("c2", { place: "Tooting Bec track" });

    const ids = sent("meetupId");
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(new Set(ids.slice(1)).size).toBe(4);
  });

  it("a new Circle is the same one until its name changes or it has landed", async () => {
    const hook = await mounted();
    const answer = { data: { spaceId: "c9", inviteCode: "NEW9CODE" } };
    callable
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce(answer)
      .mockRejectedValueOnce(lost())
      .mockResolvedValue(answer);
    const create = (title: string) =>
      act(async () => {
        await hook.current.createCircle({ type: "race", title });
      });
    await create("Spring half");
    await create("Spring half");
    await create("Spring half");
    await create("Autumn half");

    const ids = sent("spaceId");
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(new Set(ids.slice(1)).size).toBe(3);
  });

  it("does not ask again for a Circle that turned up in the list and was left", async () => {
    const hook = await mounted();
    callable.mockRejectedValueOnce(lost()).mockResolvedValue({
      data: { spaceId: "c9", inviteCode: "NEW9CODE" },
    });
    const create = () =>
      act(async () => {
        await hook.current.createCircle({ type: "race", title: "Spring half" });
      });
    await create();
    await act(async () => {
      await hook.current.leaveCircle(String(sent("spaceId")[0]));
    });
    await create();
    expect(sent("spaceId")[2]).not.toBe(sent("spaceId")[0]);
  });
});
