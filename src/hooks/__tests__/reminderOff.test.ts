/**
 * Off for the two reminders push can also carry, the streak's and Monday's
 * review. The phone schedules them while push does not, so Off has to hold
 * on the phone even when the account could not be told, and an account that
 * could not be read is not one that wants a reminder. What is asserted is
 * what the phone is holding (the notifications fake) and what the account
 * says afterwards (the Firestore fake, ADR-0009).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import {
  deferWrites,
  failNextFirestore,
  pendingWrites,
  readDoc,
  releaseWrite,
  resetFirestore,
  resumeWrites,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import {
  resetNotifications,
  scheduledIds,
  settleNotifications,
} from "@/test/notificationsHarness";

vi.mock("firebase/firestore");
const { auth } = vi.hoisted(() => ({
  auth: { currentUser: { uid: "u1" } as { uid: string } | null },
}));
vi.mock("@/lib/firebase", () => ({ db: {}, auth }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useUid: () => auth.currentUser?.uid ?? null,
  useUidForStorageKey: () => auth.currentUser?.uid ?? "anon",
}));
vi.mock("@/lib/notifications");
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({
    currentStreak: 3,
    savableStreak: 3,
    hasLoggedToday: false,
    loading: false,
  }),
}));

import { OFF_KEPT_HERE } from "@/lib/localReminderChoice";
import { REVIEW_NOTIFICATION_ID } from "@/lib/reviewReminder";
import { STREAK_NOTIFICATION_ID } from "../streakNotificationId";
import { useReviewReminderInternal } from "../useReviewReminder";
import { useStreakReminderInternal } from "../useStreakReminder";

const SETTINGS = "users/u1/settings/reminders";
type Push = Record<string, unknown> | null;

const REMINDERS = [
  {
    name: "streak",
    field: "streakEnabled",
    id: STREAK_NOTIFICATION_ID,
    use: (push: Push, key: string) => useStreakReminderInternal(push, key),
  },
  {
    name: "review",
    field: "reviewEnabled",
    id: REVIEW_NOTIFICATION_ID,
    use: (push: Push, key: string) => useReviewReminderInternal(push, key, ""),
  },
] as const;

beforeEach(() => {
  resetFirestore();
  resetNotifications();
  localStorage.clear();
  auth.currentUser = { uid: "u1" };
  vi.useFakeTimers({ toFake: ["Date"] });
  // A Monday, before either reminder's hour, with last week logged.
  vi.setSystemTime(new Date(2026, 9, 26, 7, 30));
  seedFirestore({
    "users/u1/workouts/w1": {
      completedAt: new Date(2026, 9, 21, 18),
      createdAt: new Date(2026, 9, 21, 18),
      date: "2026-10-21",
    },
    [SETTINGS]: { streakEnabled: true, reviewEnabled: true },
  });
});
afterEach(async () => {
  resumeWrites();
  cleanup();
  vi.useRealTimers();
  await act(async () => {
    await settleNotifications();
  });
  expect(unfiredFailures()).toEqual([]);
});

describe.each(REMINDERS)("the $name reminder", ({ field, id, use }) => {
  function open(push: Push = {}) {
    return renderHook(
      ({ push, key }: { push: Push; key: string }) => use(push, key),
      { initialProps: { push, key: "a" } }
    );
  }
  const armed = () => scheduledIds().includes(id);
  const settle = () =>
    act(async () => {
      await settleNotifications();
    });

  it("goes at once, while the account is still being told", async () => {
    const { result } = open();
    await waitFor(() => expect(armed()).toBe(true));
    deferWrites();
    let saving!: Promise<void>;
    act(() => {
      saving = result.current.updatePrefs({ enabled: false });
    });
    await waitFor(() => expect(armed()).toBe(false));
    expect(result.current.prefs.enabled).toBe(false);
    expect(readDoc(SETTINGS)?.[field]).toBe(true);
    expect(pendingWrites()).toEqual([SETTINGS]);
    await act(async () => {
      releaseWrite();
      await saving;
    });
    expect(readDoc(SETTINGS)?.[field]).toBe(false);
  });

  it("stays off after a restart when the account refused it, and tells it again", async () => {
    const first = open();
    await waitFor(() => expect(armed()).toBe(true));
    failNextFirestore("setDoc", { path: SETTINGS, code: "permission-denied" });
    await act(async () => {
      await expect(
        first.result.current.updatePrefs({ enabled: false })
      ).rejects.toThrow(OFF_KEPT_HERE);
    });
    await settle();
    expect(armed()).toBe(false);
    first.unmount();

    const next = open();
    await waitFor(() => expect(next.result.current.loading).toBe(false));
    await settle();
    expect(next.result.current.prefs.enabled).toBe(false);
    expect(armed()).toBe(false);
    await waitFor(() => expect(readDoc(SETTINGS)?.[field]).toBe(false));
  });

  it("once the account has the Off, a yes from another phone is a yes here", async () => {
    const first = open();
    await waitFor(() => expect(armed()).toBe(true));
    await act(() => first.result.current.updatePrefs({ enabled: false }));
    first.unmount();
    seedFirestore({ [SETTINGS]: { streakEnabled: true, reviewEnabled: true } });
    open();
    await waitFor(() => expect(armed()).toBe(true));
  });

  it("turned back on here, it is on", async () => {
    const { result } = open();
    await waitFor(() => expect(armed()).toBe(true));
    failNextFirestore("setDoc", { path: SETTINGS });
    await act(async () => {
      await result.current.updatePrefs({ enabled: false }).catch(() => {});
    });
    await act(() => result.current.updatePrefs({ enabled: true }));
    await waitFor(() => expect(armed()).toBe(true));
    expect(result.current.prefs.enabled).toBe(true);
  });

  it("carried by push, Off is not said to be off until the server has it", async () => {
    const { result } = open({ enabled: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    failNextFirestore("setDoc", { path: SETTINGS });
    await act(async () => {
      const saving = result.current.updatePrefs({ enabled: false });
      await expect(saving).rejects.not.toThrow(OFF_KEPT_HERE);
    });
    expect(result.current.prefs.enabled).toBe(true);
  });

  it("an account that cannot be read schedules nothing, and is read again", async () => {
    failNextFirestore("getDoc", { path: SETTINGS });
    const view = open();
    await settle();
    expect(armed()).toBe(false);
    expect(view.result.current.loading).toBe(true);
    view.rerender({ push: {}, key: "b" });
    await waitFor(() => expect(armed()).toBe(true));
  });

  it("another account on this phone is not held to it", async () => {
    const first = open();
    await waitFor(() => expect(armed()).toBe(true));
    failNextFirestore("setDoc", { path: SETTINGS });
    await act(async () => {
      await first.result.current
        .updatePrefs({ enabled: false })
        .catch(() => {});
    });
    await settle();
    auth.currentUser = { uid: "u2" };
    seedFirestore({
      "users/u2/settings/reminders": {
        streakEnabled: true,
        reviewEnabled: true,
      },
      "users/u2/workouts/w1": {
        completedAt: new Date(2026, 9, 21, 18),
        createdAt: new Date(2026, 9, 21, 18),
        date: "2026-10-21",
      },
    });
    first.rerender({ push: {}, key: "a" });
    await waitFor(() => expect(armed()).toBe(true));
  });
});
