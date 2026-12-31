/**
 * The plan's rest days through the provider (App1 Q32), with the one
 * Firestore fake (ADR-0009): the profile's week schedule is read from
 * `useAuth`, the programme from `programState/current`, and the save keeps
 * the day the streak is kept through for the readers that read no plan
 * (the evening nudge on the server, and other people's view of the public
 * profile).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Timestamp } from "firebase/firestore";
import {
  flushSnapshots,
  readDoc,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  writeLog,
} from "@/test/firestoreHarness";
import { restoreRealTimers } from "@/test/fakeTimers";
import { savedWorkoutDoc } from "@/test/sessionFixtures";

const h = vi.hoisted(() => ({
  workouts: null as unknown,
  profile: null as unknown,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useUid: () => "lifter",
  useAuth: () => ({ profile: h.profile }),
}));
vi.mock("@/hooks/useNutritionBadgeData", () => ({
  useNutritionBadgeData: () => ({
    macroTargetsByDay: new Map(),
    waterByDay: new Map(),
    loaded: true,
  }),
}));
vi.mock("@/lib/notifications", () => ({
  cancelNotification: vi.fn(async () => {}),
}));
vi.mock("@/hooks/useSavedRuns", () => ({
  useSavedRuns: () => ({
    runs: [],
    loading: false,
    answered: true,
    failed: false,
    evidenceReady: false,
    refresh: () => {},
  }),
}));
vi.mock("@/hooks/useSavedSessions", () => ({
  useSavedSessions: () => h.workouts,
}));

import { StreaksProvider, useStreaks } from "../useStreaks";
import { parseSavedWorkout } from "@/lib/savedWorkouts";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

const STREAKS = "users/lifter/streaks/data";
const day = (daysAgo: number) =>
  localDateString(addLocalDays(new Date(), -daysAgo));
const weekdayOf = (daysAgo: number) => parseLocalDate(day(daysAgo)).getDay();
const workouts = (daysAgo: number[]) => ({
  items: daysAgo.map((n) =>
    parseSavedWorkout(`w${n}`, savedWorkoutDoc(day(n)))!
  ),
  loading: false,
  answered: true,
  failed: false,
  evidenceReady: false,
  refresh: () => {},
});
/** A two-day lifter whose lifting days are the weekdays of these days. */
const lifterOn = (...daysAgo: number[]) => {
  const lifting = daysAgo.map(weekdayOf);
  return {
    weekSchedule: Array.from({ length: 7 }, (_, d) => ({
      day: d,
      type: lifting.includes(d) ? "lift" : "rest",
    })),
    createdAt: { toMillis: () => Date.now() - 60 * 86_400_000 },
  };
};

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  seedFirestore({ [STREAKS]: { badges: [] } });
});
afterEach(() => cleanup());

async function settle() {
  const view = renderHook(() => useStreaks(), { wrapper: StreaksProvider });
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return view;
}

describe("useStreaks — the plan's rest days keep the streak", () => {
  it.each([false, true])(
    "a long break clears today's count without copying an older best over a queued save (private record %s)",
    async (split) => {
      h.profile = lifterOn(0, 2);
      h.workouts = workouts([28, 32, 35, 39, 42, 46]);
      const earlier = {
        currentStreak: 15,
        longestStreak: 15,
        lastActiveDate: day(28),
        anchorStreak: 15,
        anchorDate: day(28),
        keptThrough: day(27),
      };
      seedFirestore({
        [STREAKS]: {
          ...earlier,
          ...(split ? { privateStreak: earlier } : {}),
          totalActiveDays: 5,
          badges: [],
        },
      });
      const view = await settle();
      expect(view.result.current.currentStreak).toBe(0);
      const saves = writeLog().filter((w) => w.path === STREAKS);
      expect(saves).toHaveLength(1);
      const patch = saves[0].data as Record<string, unknown>;
      expect(patch.totalActiveDays).toBe(6);
      const owner = split ? patch.privateStreak : patch;
      expect(owner).toMatchObject({ currentStreak: 0 });
      for (const key of Object.keys(earlier)) {
        if (key !== "currentStreak") expect(owner).not.toHaveProperty(key);
      }
      expect(readDoc(STREAKS)).toMatchObject(
        split
          ? { privateStreak: { ...earlier, currentStreak: 0 } }
          : { ...earlier, currentStreak: 0 }
      );
    }
  );

  it.each([false, true])(
    "a return after weeks away does not send alternating saved rest forecasts back to Firestore (sharing %s)",
    async (showStreakOnProfile) => {
      h.profile = { ...lifterOn(0, 2), showStreakOnProfile };
      h.workouts = workouts([28, 32, 35, 39, 42, 46]);
      const saved = (longestStreak: number, through: number) => ({
        currentStreak: 0,
        longestStreak,
        lastActiveDate: day(28),
        anchorStreak: 15,
        anchorDate: day(28),
        keptThrough: day(through),
        totalActiveDays: 6,
        badges: [],
      });
      seedFirestore({ [STREAKS]: saved(15, 27) });
      const view = await settle();
      const writes = () => writeLog().filter((w) => w.path === STREAKS).length;
      const before = writes();
      // Two local snapshots can be in flight when the week changes.
      // Both already say zero. Neither owes a change to the streak.
      for (const echo of [saved(18, 22), saved(15, 27), saved(18, 22)]) {
        seedFirestore({ [STREAKS]: echo });
        await flushSnapshots();
        expect(view.result.current.currentStreak).toBe(0);
        expect(view.result.current.longestStreak).toBe(echo.longestStreak);
        expect(writes()).toBe(before);
      }
    }
  );

  it("a lifter who logs only lifts keeps every day, and saves the day it is kept through", async () => {
    // Lifts today and three days ago, each week; logged for two weeks.
    h.profile = { ...lifterOn(0, 3), showStreakOnProfile: true };
    h.workouts = workouts([0, 3, 7, 10]);
    const view = await settle();
    expect(view.result.current.currentStreak).toBe(11);
    expect(view.result.current.restToday).toBe(false);
    expect(view.result.current.restTomorrow).toBe(true);
    expect(view.result.current.coversRestDays).toBe(true);
    await waitFor(() => expect(readDoc(STREAKS)?.currentStreak).toBe(11));
    // The covered days stay named once the save has landed and the walk
    // stops at the stored pair: the sheet rings them.
    await waitFor(() => expect(readDoc(STREAKS)?.anchorDate).toBe(day(0)));
    expect(view.result.current.restDates).toEqual(
      [1, 2, 4, 5, 6, 8, 9].map(day)
    );
    // Kept through the three rest days ahead, to the day before the next
    // lift: what the server's nudge and the opted-in public profile read.
    expect(readDoc(STREAKS)).toMatchObject({
      anchorStreak: 11,
      anchorDate: day(0),
      lastActiveDate: day(0),
      keptThrough: day(-3),
    });
    expect(readDoc("users/lifter/public/profile")).toMatchObject({
      currentStreak: 11,
      lastActiveDate: day(-3),
    });
  });

  it("keeps the streak off the public profile unless showStreakOnProfile is enabled (Lock S5)", async () => {
    h.profile = lifterOn(0, 3);
    h.workouts = workouts([0, 3, 7, 10]);
    await settle();
    await waitFor(() => expect(readDoc(STREAKS)?.currentStreak).toBe(11));
    expect(readDoc("users/lifter/public/profile")).toBeUndefined();
  });

  it("ill, it stands still: nothing is added, stored or asked for", async () => {
    h.profile = lifterOn(0, 4);
    h.workouts = workouts([4, 7, 11, 14]);
    seedFirestore({
      "users/lifter/programState/current": {
        runDays: [],
        runPlan: { pause: { kind: "ill", since: day(3), askedWeek: day(3) } },
      },
    });
    const view = await settle();
    // Eleven days to the last lift, then three ill days and today.
    expect(view.result.current.currentStreak).toBe(11);
    expect(view.result.current.heldDates).toEqual([0, 1, 2, 3].map(day));
    // No evening reminder, today or tomorrow.
    expect(view.result.current.restToday).toBe(true);
    expect(view.result.current.restTomorrow).toBe(true);
    // What the server's badges and its evening nudge read.
    await waitFor(() =>
      expect(readDoc(STREAKS)).toMatchObject({
        keptThrough: day(1),
        privateStreak: {
          currentStreak: 11,
          longestStreak: 11,
          anchorStreak: 11,
          anchorDate: day(4),
          writtenAt: expect.anything(),
        },
      })
    );
    const own = readDoc(STREAKS)?.privateStreak as { keptThrough: string };
    expect(own.keptThrough >= day(-60)).toBe(true);
  });

  it("retains a log older than the diary only across a verified hold", async () => {
    h.profile = {
      ...lifterOn(0, 1, 2, 3, 4, 5, 6),
      createdAt: Timestamp.fromDate(addLocalDays(new Date(), -180)),
      showStreakOnProfile: true,
    };
    h.workouts = workouts([]);
    const visit = async (from: number) => {
      cleanup();
      resetFirestore();
      seedFirestore({
        [STREAKS]: {
          badges: [],
          anchorDate: day(120),
          lastActiveDate: day(120),
          anchorStreak: 8,
          currentStreak: 8,
          longestStreak: 8,
        },
        "users/lifter/programState/current": {
          runDays: [],
          runPlan: {
            pause: { kind: "ill", since: day(from), askedWeek: day(from) },
          },
        },
      });
      return (await settle()).result.current;
    };
    const kept = await visit(119);
    expect(kept.currentStreak).toBe(8);
    expect(kept.activeDates.size).toBe(0);
    expect(kept.totalActiveDays).toBe(0);
    expect(readDoc("users/lifter/public/profile")?.currentStreak).toBe(0);
    expect((await visit(116)).currentStreak).toBe(0);
  });

  it("counts one day for any meals while ill, without counting empty entries", async () => {
    h.profile = lifterOn(0, 4);
    h.workouts = workouts([4, 7, 11, 14]);
    const meal = {
      items: [{ name: "Porridge", calories: 300 }],
      totalCalories: 300,
      createdAt: Timestamp.fromDate(new Date()),
      date: day(0),
    };
    seedFirestore({
      "users/lifter/programState/current": {
        runDays: [],
        runPlan: { pause: { kind: "ill", since: day(3), askedWeek: day(3) } },
      },
      "users/lifter/meals/yesterday": { ...meal, date: day(1), items: [] },
      "users/lifter/meals/breakfast": meal,
      "users/lifter/meals/lunch": meal,
    });
    const view = await settle();
    expect(view.result.current.currentStreak).toBe(12);
    expect(view.result.current.heldDates).toEqual([1, 2, 3].map(day));
    expect(view.result.current.loggedOn(day(0)).meals).toBe(2);
    expect(view.result.current.totalActiveDays).toBe(5);
    expect(readDoc(STREAKS)).toMatchObject({
      privateStreak: {
        anchorStreak: 12,
        anchorDate: day(0),
        currentStreak: 12,
      },
    });
  });

  it("calculates a private pickup across a pause without putting it on a post", async () => {
    h.profile = lifterOn(0, 1, 2, 3, 4, 5, 6);
    h.workouts = workouts([6, 7, 8]);
    seedFirestore({
      "users/lifter/programState/current": {
        runDays: [],
        runsOff: [{ from: day(5), until: day(1), lifts: true }],
      },
    });
    const view = await settle();
    expect(view.result.current.pickUp).toEqual({ was: 3, will: 5 });
    expect(view.result.current.pickUpOff?.heldDates).toEqual(
      [2, 3, 4, 5].map(day)
    );
    expect(view.result.current.streakWithDay(day(0))).toEqual({
      before: 0,
      after: 1,
    });
  });

  it("other people read the same streak, whether or not the person said they were ill or hurt", async () => {
    const PUBLIC = "users/lifter/public/profile";
    const readBy = async (kind: "ill" | "stopped" | null, profile: object) => {
      cleanup();
      resetFirestore();
      h.profile = { ...profile, showStreakOnProfile: true };
      h.workouts = workouts([4, 7, 11, 14]);
      seedFirestore({
        [STREAKS]: { badges: [] },
        ...(kind && {
          "users/lifter/programState/current": {
            runDays: [],
            runPlan: { pause: { kind, since: day(3), askedWeek: day(3) } },
          },
        }),
      });
      await settle();
      await waitFor(() => expect(readDoc(PUBLIC)).toBeDefined());
      return readDoc(PUBLIC);
    };
    const lifter = lifterOn(0, 4);
    const runner = {
      ...lifter,
      weekSchedule: lifter.weekSchedule.map((d) => ({
        ...d,
        type: d.type === "lift" ? "run" : "rest",
      })),
    };
    const said = await readBy(null, lifter);
    // Lifts today and four days ago: kept through yesterday, not next week.
    expect(said).toMatchObject({ lastActiveDate: day(1) });
    expect(await readBy("ill", lifter)).toEqual(said);
    expect(await readBy("stopped", runner)).toEqual(await readBy(null, runner));
  });

  it("the first session back posts the streak other people read, not the one the days off held", async () => {
    // Logged every day for 29 days, off for ten, and back today.
    const across = async (kind: "ill" | null) => {
      cleanup();
      resetFirestore();
      h.profile = lifterOn(0, 3);
      h.workouts = workouts(Array.from({ length: 29 }, (_, n) => 11 + n));
      seedFirestore({
        [STREAKS]: { badges: [] },
        ...(kind && {
          "users/lifter/programState/current": {
            runDays: [],
            runsOff: [{ from: day(10), until: day(0), lifts: true }],
          },
        }),
      });
      const view = await settle();
      return {
        own: view.result.current.savableStreak,
        post: view.result.current.streakWithDay(day(0)),
      };
    };
    const said = await across("ill");
    const unsaid = await across(null);
    // The streak is the person's to see, and stands at 29.
    expect(said.own).toBe(29);
    expect(unsaid.own).toBe(0);
    expect(unsaid.post).toEqual({ before: 0, after: 1 });
    expect(said.post).toEqual(unsaid.post);
  });

  it("goes on reading the same to other people on the visits after, from the certificate it saved", async () => {
    const PUBLIC = "users/lifter/public/profile";
    vi.useFakeTimers({ toFake: ["Date"] });
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    try {
      /** Logged for 21 days, off for ten, back today and tomorrow: what is
       *  stored after each of the two visits. */
      const twoVisits = async (isIll: boolean) => {
        cleanup();
        resetFirestore();
        vi.setSystemTime(noon);
        const today = day(0);
        const logged = Array.from({ length: 21 }, (_, n) => day(11 + n));
        h.profile = {
          ...lifterOn(0, 1, 2, 3, 4, 5, 6),
          showStreakOnProfile: true,
        };
        seedFirestore({
          // As the last visit before the days off left it.
          [STREAKS]: {
            badges: [],
            currentStreak: 21,
            longestStreak: 21,
            anchorStreak: 21,
            anchorDate: day(11),
            lastActiveDate: day(11),
          },
          ...(isIll && {
            "users/lifter/programState/current": {
              runDays: [],
              runsOff: [{ from: day(10), until: today, lifts: true }],
            },
          }),
        });
        const visit = async () => {
          cleanup();
          logged.push(day(0));
          const ago = (key: string) =>
            Math.round(
              (parseLocalDate(day(0)).getTime() -
                parseLocalDate(key).getTime()) /
                86_400_000
            );
          h.workouts = workouts(logged.map(ago));
          const view = await settle();
          await waitFor(() =>
            expect(readDoc(PUBLIC)?.lastActiveDate).toBe(day(0))
          );
          const shown = readDoc(PUBLIC)!;
          // A legacy post reads these flat fields even with sharing off.
          expect(readDoc(STREAKS)).toMatchObject({
            currentStreak: shown.currentStreak,
            longestStreak: shown.longestStreak,
            anchorStreak: shown.currentStreak,
            anchorDate: day(0),
            keptThrough: shown.lastActiveDate,
          });
          return {
            own: view.result.current.currentStreak,
            saved: readDoc(STREAKS)?.publicStreak,
            shown: readDoc(PUBLIC),
          };
        };
        const first = await visit();
        vi.setSystemTime(addLocalDays(noon, 1));
        return { today, first, second: await visit() };
      };
      const said = await twoVisits(true);
      const unsaid = await twoVisits(false);
      expect([said.first.own, said.second.own]).toEqual([22, 23]);
      expect(said.first.saved).toEqual({
        streak: 1,
        date: said.today,
        longest: 21,
      });
      expect(unsaid.first.shown).toMatchObject({ currentStreak: 1 });
      expect(unsaid.second.shown).toMatchObject({ currentStreak: 2 });
      expect(said.first.shown).toEqual(unsaid.first.shown);
      expect(said.second.shown).toEqual(unsaid.second.shown);
    } finally {
      await restoreRealTimers();
    }
  });

  it("migrates a flat pause certificate without giving the private best to legacy readers", async () => {
    h.profile = lifterOn(0, 1, 2, 3, 4, 5, 6);
    h.workouts = workouts([0, 1]);
    const owner = {
      currentStreak: 200,
      longestStreak: 201,
      anchorStreak: 200,
      anchorDate: day(0),
      lastActiveDate: day(0),
      keptThrough: day(0),
    };
    const shown = { streak: 2, date: day(0), longest: 29 };
    seedFirestore({
      [STREAKS]: {
        ...owner,
        publicStreak: shown,
        badges: [{ id: "month_master", earnedAt: new Date().toISOString() }],
      },
    });
    const first = await settle();
    expect(first.result.current.currentStreak).toBe(200);
    expect(readDoc(STREAKS)).toMatchObject({
      privateStreak: owner,
      currentStreak: 2,
      anchorStreak: 2,
      longestStreak: 29,
      publicStreak: shown,
    });
    expect(readDoc("users/lifter/public/profile")).toBeUndefined();
    cleanup();
    const next = await settle();
    expect(next.result.current.currentStreak).toBe(200);
    expect(next.result.current.longestStreak).toBe(201);
    expect(next.result.current.streakWithDay(day(0))?.after).toBe(2);
  });

  it("saves no shorter streak from the phone's old copy of the plan", async () => {
    // Ill for ten days, said on another device, and logged again today. This
    // phone's copy of the plan doesn't hold the days off yet.
    const PLAN = "users/lifter/programState/current";
    h.profile = lifterOn(0, 1, 2, 3, 4, 5, 6);
    h.workouts = workouts([0, ...Array.from({ length: 79 }, (_, n) => 11 + n)]);
    const saved = {
      badges: [],
      currentStreak: 200,
      longestStreak: 200,
      anchorStreak: 200,
      anchorDate: day(11),
      lastActiveDate: day(11),
    };
    seedFirestore({ [STREAKS]: saved, [PLAN]: { runDays: [] } });
    setSnapshotMetadata(PLAN, { fromCache: true });
    const view = await settle();
    expect(view.result.current.currentStreak).toBe(1);
    expect(readDoc(STREAKS)).toEqual(saved);

    await act(async () => {
      setSnapshotMetadata(PLAN, { fromCache: false });
      seedFirestore({
        [PLAN]: {
          runDays: [],
          runsOff: [{ from: day(10), until: day(0), lifts: true }],
        },
      });
    });
    await waitFor(() =>
      expect(readDoc(STREAKS)).toMatchObject({
        currentStreak: 1,
        anchorStreak: 1,
        longestStreak: 200,
        privateStreak: {
          currentStreak: 201,
          anchorStreak: 201,
          anchorDate: day(0),
        },
      })
    );
    expect(view.result.current.currentStreak).toBe(201);
  });

  it("saves a streak that did end once the server has answered with the same plan", async () => {
    const PLAN = "users/lifter/programState/current";
    h.profile = lifterOn(0, 1, 2, 3, 4, 5, 6);
    h.workouts = workouts([0, 11, 12]);
    seedFirestore({
      [STREAKS]: {
        badges: [],
        currentStreak: 200,
        longestStreak: 200,
        anchorStreak: 200,
        anchorDate: day(11),
        lastActiveDate: day(11),
      },
      [PLAN]: { runDays: [] },
    });
    setSnapshotMetadata(PLAN, { fromCache: true });
    await settle();
    expect(readDoc(STREAKS)?.anchorStreak).toBe(200);
    await act(async () => {
      setSnapshotMetadata(PLAN, { fromCache: false });
    });
    await waitFor(() =>
      expect(readDoc(STREAKS)).toMatchObject({
        currentStreak: 1,
        anchorStreak: 1,
        longestStreak: 200,
      })
    );
  });

  it("on a rest day, the day counts and nothing is asked of it", async () => {
    h.profile = lifterOn(1, 4);
    h.workouts = workouts([1, 4, 8, 11]);
    const view = await settle();
    expect(view.result.current.restToday).toBe(true);
    expect(view.result.current.hasLoggedToday).toBe(false);
    expect(view.result.current.currentStreak).toBe(12);
    // The pair ends on the last lift; the rest days after it are the plan's.
    await waitFor(() =>
      expect(readDoc(STREAKS)).toMatchObject({
        currentStreak: 12,
        anchorStreak: 11,
        anchorDate: day(1),
        keptThrough: day(-2),
      })
    );
  });

  it("reads the programme's run days: a run on a pattern rest day asks for it", async () => {
    // The same lifter, with a run moved onto yesterday.
    h.profile = lifterOn(0, 3);
    h.workouts = workouts([0, 3, 7, 10]);
    seedFirestore({
      "users/lifter/programState/current": {
        runDays: [
          {
            id: "moved",
            date: day(1),
            dayIndex: weekdayOf(1),
            templateId: "easy_run",
            type: "easy",
            status: "planned",
          },
        ],
      },
    });
    const view = await settle();
    // Yesterday's run missed is the week's forgiven day.
    expect(view.result.current.bridgedDates).toEqual([day(1)]);
    expect(view.result.current.currentStreak).toBe(11);
  });

  it("with no profile, there is no plan: the lifts alone hold a day", async () => {
    h.profile = null;
    h.workouts = workouts([0, 3, 7, 10]);
    const view = await settle();
    expect(view.result.current.currentStreak).toBe(1);
    expect(view.result.current.coversRestDays).toBe(false);
    expect(view.result.current.restToday).toBe(false);
  });
});
