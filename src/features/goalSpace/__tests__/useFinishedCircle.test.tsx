/**
 * The Circle on a finish screen: read through the real hooks and the
 * Firestore fake, so the session just saved is counted from the phone's own
 * saved sessions, and the server's copy of the week is not waited for.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const callable = vi.hoisted(() => vi.fn());
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn(() => callable),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: toastMock }));
const h = vi.hoisted(() => ({
  profile: { uid: "me", weeklyWorkoutsTarget: 3, weeklyRunDaysTarget: 0 },
  blocked: new Set<string>(),
  restricted: false,
  kudos: { enabled: undefined as boolean | undefined },
}));
vi.mock("@/lib/auth", () => ({
  useOptionalProfileSelector: (pick: (p: unknown) => unknown) =>
    pick(h.profile),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ blocked: h.blocked, ready: true }),
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: h.restricted, loading: false }),
}));
vi.mock("@/hooks/usePostCompletionKudos", () => ({
  usePostCompletionKudos: ({ enabled }: { enabled?: boolean }) => {
    h.kudos.enabled = enabled;
    return { candidate: null };
  },
}));

import SavedSessionKudos from "@/components/social/SavedSessionKudos";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { weekDays } from "@/lib/weekRuns";
import { loadWordFilter } from "@/lib/wordFilter";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

const WEEK = localWeekKey();
const TODAY = localDateString();
const today = weekDays(WEEK).map((day) => (day === TODAY ? 1 : 0));
const none = today.map(() => 0);

const member = (uid: string, name: string, extra: object = {}) => ({
  uid,
  displayName: name,
  photoURL: null,
  role: "member",
  joinedAt: 1,
  week: { weekKey: WEEK, lifts: none, runs: none, planned: 3 },
  ...extra,
});

function seedCircle(members: Record<string, object>, space: object = {}) {
  seedFirestore({
    "users/me/journeys/c1": { goalSpaceId: "c1" },
    "goalSpaces/c1": {
      id: "c1",
      type: "strength_block",
      title: "Autumn Crew",
      visibility: "invite_only",
      ownerId: "me",
      memberCount: Object.keys(members).length,
      maxMembers: 8,
      targetDate: null,
      active: true,
      createdAt: 1,
      ...space,
    },
    ...Object.fromEntries(
      Object.entries(members).map(([uid, doc]) => [
        `goalSpaces/c1/members/${uid}`,
        doc,
      ])
    ),
  });
}
/** The lift just saved, as it is on the phone. */
const SAVED = {
  "users/me/workouts/w1": { date: TODAY, name: "Push", exercises: [] },
};

async function finish() {
  render(<SavedSessionKudos uid="me" fromName="Me" />);
  await act(async () => {});
  await act(async () => {});
}

beforeAll(async () => {
  await loadWordFilter();
});
beforeEach(() => {
  resetFirestore();
  callable.mockReset();
  callable.mockImplementation(async (sent: { to?: string[] }) => ({
    data: { cheered: sent.to ?? [] },
  }));
  toastMock.error.mockClear();
  h.blocked = new Set();
  h.restricted = false;
  h.kudos.enabled = undefined;
});

describe("the Circle on a finish screen", () => {
  it("counts the session just saved, and sends the one cheer it offers", async () => {
    seedCircle({
      me: member("me", "Me"),
      maya: member("maya", "Maya Chen", {
        week: { weekKey: WEEK, lifts: none, runs: today, planned: 3 },
      }),
    });
    seedFirestore(SAVED);
    await finish();
    // The server has not counted it yet: its copy of the week says none.
    expect(await screen.findByText("That’s 2 of 6 this week")).toBeVisible();
    expect(screen.getByText("Autumn Crew")).toBeVisible();
    expect(screen.getByText("Maya ran today.")).toBeVisible();
    expect(h.kudos.enabled).toBe(false);

    await act(
      async () =>
        void fireEvent.click(screen.getByRole("button", { name: "Cheer Maya" }))
    );
    const sent = screen.getByRole("button", { name: "Sent" });
    expect(callable).toHaveBeenCalledExactlyOnceWith({
      action: "cheer",
      spaceId: "c1",
      to: ["maya"],
      today: TODAY,
    });
    fireEvent.click(sent);
    expect(callable).toHaveBeenCalledTimes(1);
  });

  it("offers the cheer again when it could not be sent", async () => {
    seedCircle({
      me: member("me", "Me"),
      maya: member("maya", "Maya Chen", {
        status: { weekKey: WEEK, value: "push", at: 1 },
      }),
    });
    await finish();
    callable.mockRejectedValue(new Error("unavailable"));
    await act(
      async () =>
        void fireEvent.click(screen.getByRole("button", { name: "Cheer Maya" }))
    );
    expect(toastMock.error).toHaveBeenCalledWith(
      "Couldn’t send it. Try again."
    );
    expect(screen.getByRole("button", { name: "Cheer Maya" })).toBeVisible();
  });

  it("gives a restricted account the week and no cheer", async () => {
    h.restricted = true;
    seedCircle({
      me: member("me", "Me"),
      maya: member("maya", "Maya Chen", {
        week: { weekKey: WEEK, lifts: today, runs: none, planned: 3 },
      }),
    });
    await finish();
    expect(screen.getByText("That’s 1 of 6 this week")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["someone in no Circle", () => {}],
    ["a Circle of one", () => seedCircle({ me: member("me", "Me") })],
    [
      "a Circle their days are switched off in",
      () =>
        seedCircle({
          me: member("me", "Me", { sharesWeek: false, week: undefined }),
          maya: member("maya", "Maya"),
        }),
    ],
    [
      "a Circle that has ended",
      () =>
        seedCircle(
          { me: member("me", "Me"), maya: member("maya", "Maya") },
          { active: false }
        ),
    ],
    [
      "a Circle whose only other member is across a block",
      () => {
        h.blocked = new Set(["maya"]);
        seedCircle({ me: member("me", "Me"), maya: member("maya", "Maya") });
      },
    ],
  ])(
    "draws no Circle for %s, and lets the props prompt in",
    async (_, seed) => {
      seed();
      await finish();
      expect(screen.queryByText(/this week/)).toBeNull();
      expect(h.kudos.enabled).toBe(true);
    }
  );
});
