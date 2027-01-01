/**
 * A Circle's week (functions/lib/circleWeeks.js): each member's days and
 * plan on their own place in the Circle, counted from their saved sessions
 * and never incremented; what they say of it; and cheers.
 *
 * Driven through the in-memory Firestore, which applies the queries and the
 * transactions as Firestore does. Every date is derived from the clock, so
 * the suite means the same thing on any day and under the +90-day run.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const weeks = require("../lib/circleWeeks");
const { leaveGoalSpace } = require("../lib/goalSpaceMembership");
const { resolveTarget } = require("../lib/goalSpaceLifecycle");
const { weekKeyOf } = require("../lib/weekTally");
const ledger = require("../lib/accountDeletionLedger");

const DAY = 24 * 60 * 60 * 1000;
/** Noon on the Wednesday of this week in UTC, so a day either side is still
 *  in the week whatever day the suite runs on. */
const MONDAY = weekKeyOf(new Date().toISOString().slice(0, 10));
const at = (i, hour = 12) =>
  Date.parse(`${MONDAY}T00:00:00Z`) + i * DAY + hour * 60 * 60 * 1000;
const day = (i) => new Date(at(i)).toISOString().slice(0, 10);
const NOW = at(2);
const TODAY = day(2);
const SPACE = "crew";

const run = (date, extra = {}) => ({
  date,
  distance: 5000,
  duration: 1500,
  ...extra,
});
const lift = (date) => ({
  date,
  exercises: [{ name: "Squat", sets: [{ reps: 5, weightKg: 100 }] }],
  totalVolume: 500,
});
const plan = (liftDays, runs = 0) => ({
  weekSchedule: Array.from({ length: 7 }, (_, d) => ({
    day: d,
    type: liftDays.includes(d) ? "lift" : "rest",
  })),
  weeklyRunDaysTarget: runs,
});

/** A live Circle with these members, each with a profile and a link to it. */
function circle(uids, extra = {}) {
  const seed = {
    [`goalSpaces/${SPACE}`]: { id: SPACE, active: true, ownerId: uids[0] },
  };
  for (const uid of uids) {
    seed[`users/${uid}`] = plan([1, 3, 5]);
    seed[`users/${uid}/journeys/${SPACE}`] = { goalSpaceId: SPACE };
    seed[`goalSpaces/${SPACE}/members/${uid}`] = {
      uid,
      displayName: uid,
      role: "member",
    };
  }
  return memoryFirestore({ ...seed, ...extra });
}
const member = (db, uid, space = SPACE) =>
  db.data.get(`goalSpaces/${space}/members/${uid}`);
const week = (db, uid, space = SPACE) => member(db, uid, space).week;

describe("a member's week", () => {
  it("is the lifts and runs of each day, and the plan's sessions, and nothing else of them", async () => {
    const db = circle(["ana"], {
      "users/ana/workouts/w1": lift(day(0)),
      "users/ana/workouts/w2": lift(day(2)),
      "users/ana/runs/r1": run(day(2)),
      "users/ana/runs/last": run(day(-1)),
      "users/ana/runs/short": run(day(1), { distance: 20 }),
      "users/ana/runs/typed": run(day(1), {
        healthImport: {
          workoutId: "A",
          sourceId: "x",
          recordedByDevice: false,
        },
      }),
    });
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    expect(week(db, "ana")).toEqual({
      weekKey: MONDAY,
      lifts: [1, 0, 1, 0, 0, 0, 0],
      runs: [0, 0, 1, 0, 0, 0, 0],
      planned: 3,
    });
    // The rest of their place is as it was.
    expect(member(db, "ana")).toMatchObject({
      uid: "ana",
      displayName: "ana",
      role: "member",
    });
  });

  it("is counted again, so the same session told twice is one session and a deleted one goes", async () => {
    const db = circle(["ana"], { "users/ana/workouts/w1": lift(TODAY) });
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    expect(week(db, "ana").lifts).toEqual([0, 0, 1, 0, 0, 0, 0]);
    db.data.delete("users/ana/workouts/w1");
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    expect(week(db, "ana").lifts).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("holds no more than a phone can draw, whatever the profile says", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [
        `users/ana/workouts/w${i}`,
        lift(TODAY),
      ])
    );
    const db = circle(["ana"], many);
    db.data.get("users/ana").weeklyRunDaysTarget = 1e12;
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    expect(week(db, "ana")).toMatchObject({
      lifts: [0, 0, weeks.DAY_SESSIONS_MAX, 0, 0, 0, 0],
      planned: weeks.PLANNED_MAX,
    });
  });

  it("goes to every Circle they are in, and to no Space", async () => {
    const db = circle(["ana"], {
      "goalSpaces/other": { id: "other", active: true },
      "goalSpaces/other/members/ana": { uid: "ana" },
      "users/ana/journeys/other": { goalSpaceId: "other" },
      "spaces/runners/members/ana": { uid: "ana" },
      "users/ana/runs/r1": run(TODAY),
    });
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    expect(week(db, "ana").runs[2]).toBe(1);
    expect(week(db, "ana", "other").runs[2]).toBe(1);
    expect(db.data.get("spaces/runners/members/ana").week).toBeUndefined();
  });

  it("is the week of where they are", async () => {
    // Sunday 23:00 UTC is Monday morning in Auckland.
    const now = at(-1, 23);
    const db = circle(["ana", "ben"], {
      "users/ana": { ...plan([1]), timezone: "Pacific/Auckland" },
      "users/ben": { ...plan([1]), timezone: "Europe/London" },
      "users/ana/runs/r1": run(MONDAY),
      "users/ben/runs/r1": run(day(-1)),
    });
    await weeks.refreshMemberCircles(db, "ana", [MONDAY], { now });
    await weeks.refreshMemberCircles(db, "ben", [day(-1)], { now });
    expect(week(db, "ana")).toMatchObject({ weekKey: MONDAY });
    expect(week(db, "ben")).toMatchObject({ weekKey: day(-7) });
  });

  it("reads nothing for a session weeks old, or for someone in no Circle", async () => {
    const db = circle(["ana"], { "users/ana/runs/r1": run(day(-30)) });
    await weeks.refreshMemberCircles(db, "ana", [day(-30)], { now: NOW });
    expect(week(db, "ana")).toBeUndefined();
    await expect(
      weeks.refreshMemberCircles(db, "zoe", [TODAY], { now: NOW })
    ).resolves.toEqual({ changed: 0 });
  });

  it("is nobody's to see once they are restricted, and comes back when that is lifted", async () => {
    const db = circle(["ana"], { "users/ana/runs/r1": run(TODAY) });
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    expect(week(db, "ana")).toBeDefined();
    member(db, "ana").status = { weekKey: MONDAY, value: "push", at: 1 };
    db.data.set("globalRestrictedUids/ana", { uid: "ana" });
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    expect(member(db, "ana")).not.toHaveProperty("week");
    expect(member(db, "ana")).not.toHaveProperty("status");
    db.data.delete("globalRestrictedUids/ana");
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    expect(week(db, "ana").runs[2]).toBe(1);
  });

  it("is not written for an account being deleted, in an ended Circle, or for someone who has left", async () => {
    const db = circle(["ana", "ben", "cat"], {
      "users/ana/runs/r1": run(TODAY),
      "users/ben/runs/r1": run(TODAY),
      "users/cat/runs/r1": run(TODAY),
      "accountDeletionRequests/ana": { status: ledger.STATUS.RUNNING },
    });
    db.data.delete(`goalSpaces/${SPACE}/members/cat`);
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    await weeks.syncMemberCircles(db, "cat", { now: NOW });
    expect(member(db, "ana")).not.toHaveProperty("week");
    expect(member(db, "cat")).toBeUndefined();
    db.data.set(`goalSpaces/${SPACE}`, { id: SPACE, active: false });
    await weeks.syncMemberCircles(db, "ben", { now: NOW });
    expect(member(db, "ben")).not.toHaveProperty("week");
  });
});

describe("the first look in a new week", () => {
  it("moves everyone's week on, and leaves one already current alone", async () => {
    const old = {
      weekKey: day(-7),
      lifts: [1, 1, 1, 0, 0, 0, 0],
      runs: [0, 0, 0, 0, 0, 0, 0],
      planned: 3,
    };
    const db = circle(["ana", "ben", "cat"], {
      "users/ben/workouts/w1": lift(MONDAY),
    });
    member(db, "ana").week = old;
    member(db, "ben").week = old;
    await weeks.syncMemberCircles(db, "cat", { now: NOW });
    const before = week(db, "cat");
    const res = await weeks.refreshCircle({
      db,
      uid: "ana",
      spaceId: SPACE,
      now: NOW + 1000,
    });
    expect(res).toEqual({ changed: 2 });
    expect(week(db, "ana")).toMatchObject({
      weekKey: MONDAY,
      lifts: [0, 0, 0, 0, 0, 0, 0],
      planned: 3,
    });
    expect(week(db, "ben")).toMatchObject({
      weekKey: MONDAY,
      lifts: [1, 0, 0, 0, 0, 0, 0],
    });
    expect(week(db, "cat")).toEqual(before);
  });

  it("is refused to someone who is not in the Circle, and writes nothing for them", async () => {
    const db = circle(["ana"]);
    await expect(
      weeks.refreshCircle({ db, uid: "mal", spaceId: SPACE, now: NOW })
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(week(db, "ana")).toBeUndefined();
  });

  it("passes over someone who has switched their days off", async () => {
    const db = circle(["ana", "ben"], { "users/ben/runs/r1": run(TODAY) });
    member(db, "ben").sharesWeek = false;
    await weeks.refreshCircle({ db, uid: "ana", spaceId: SPACE, now: NOW });
    expect(week(db, "ana")).toBeDefined();
    expect(week(db, "ben")).toBeUndefined();
  });
});

describe("when a Circle ends", () => {
  /** Everyone's week counted, and the last of them asking for a push. */
  const ending = async (uids, extra = {}) => {
    const db = circle(uids, extra);
    for (const uid of uids)
      await weeks.syncMemberCircles(db, uid, { now: NOW });
    member(db, uids.at(-1)).status = { weekKey: MONDAY, value: "push", at: 1 };
    expect(week(db, uids.at(-1))).toBeDefined();
    return db;
  };

  it("wrapping it up takes everyone's week off with it", async () => {
    const db = await ending(["ana", "ben"]);
    await resolveTarget({
      firestore: db,
      uid: "ana",
      spaceId: SPACE,
      action: "wrap",
      now: NOW,
    });
    for (const uid of ["ana", "ben"]) {
      expect(member(db, uid)).toMatchObject({ uid });
      expect(member(db, uid)).not.toHaveProperty("week");
      expect(member(db, uid)).not.toHaveProperty("status");
    }
  });

  it("so does its owner leaving with nobody to take it on, and not with somebody", async () => {
    const leave = (db) =>
      leaveGoalSpace({ firestore: db, uid: "ana", spaceId: SPACE });
    const passed = await ending(["ana", "ben"]);
    await leave(passed);
    expect(week(passed, "ben")).toBeDefined();

    const ended = await ending(["ana", "ben"]);
    ended.data.set("globalRestrictedUids/ben", { at: 1 });
    await leave(ended);
    expect(ended.data.get(`goalSpaces/${SPACE}`).active).toBe(false);
    expect(member(ended, "ben")).not.toHaveProperty("week");
    expect(member(ended, "ben")).not.toHaveProperty("status");
  });
});

describe("switching your days off", () => {
  it("takes the week out of the Circle and keeps it out, and on puts it back", async () => {
    const db = circle(["ana"], { "users/ana/runs/r1": run(TODAY) });
    const asked = { db, uid: "ana", spaceId: SPACE, now: NOW };
    await weeks.syncMemberCircles(db, "ana", { now: NOW });
    await weeks.setSharing({ ...asked, shares: false });
    expect(member(db, "ana")).toMatchObject({ sharesWeek: false });
    expect(member(db, "ana")).not.toHaveProperty("week");
    await weeks.refreshMemberCircles(db, "ana", [TODAY], { now: NOW });
    expect(member(db, "ana")).not.toHaveProperty("week");
    await weeks.setSharing({ ...asked, shares: true });
    expect(member(db, "ana")).not.toHaveProperty("sharesWeek");
    expect(week(db, "ana").runs[2]).toBe(1);
  });

  it("takes only true or false, and only from a member", async () => {
    const db = circle(["ana"]);
    for (const shares of [undefined, null, "false", 0])
      await expect(
        weeks.setSharing({ db, uid: "ana", spaceId: SPACE, shares })
      ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      weeks.setSharing({ db, uid: "mal", spaceId: SPACE, shares: false })
    ).rejects.toMatchObject({ code: "permission-denied" });
  });
});

describe("how your week is going", () => {
  const ask = (db, status, extra = {}) =>
    weeks.setStatus({
      db,
      uid: "ana",
      spaceId: SPACE,
      status,
      today: TODAY,
      now: NOW,
      ...extra,
    });

  it("is kept for the week, and a push asked for is told to the others", async () => {
    const db = circle(["ana", "ben", "cat"]);
    await expect(ask(db, "on_track")).resolves.toEqual({
      weekKey: MONDAY,
      tell: [],
    });
    const { tell } = await ask(db, "push");
    expect(tell.sort()).toEqual(["ben", "cat"]);
    expect(member(db, "ana").status).toEqual({
      weekKey: MONDAY,
      value: "push",
      at: NOW,
    });
    // The same again tells nobody and writes nothing.
    const writes = db.operations.length;
    await expect(ask(db, "push")).resolves.toMatchObject({ tell: [] });
    expect(db.operations.length).toBe(writes);
  });

  it("is taken back with null", async () => {
    const db = circle(["ana"]);
    await ask(db, "easy");
    await ask(db, null);
    expect(member(db, "ana")).not.toHaveProperty("status");
  });

  it("refuses a word it does not know, a day that is not today, and an ended Circle", async () => {
    const db = circle(["ana"]);
    for (const status of ["injured", "", 1, {}])
      await expect(ask(db, status)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    for (const today of [day(-3), day(6), "2026-02-30", "", undefined])
      await expect(ask(db, "push", { today })).rejects.toMatchObject({
        code: "invalid-argument",
      });
    db.data.set(`goalSpaces/${SPACE}`, { id: SPACE, active: false });
    await expect(ask(db, "push")).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });

  it("takes the phone's own day either side of the server's", async () => {
    const db = circle(["ana"]);
    // 11:00 UTC on Wednesday is Thursday in Kiritimati and, at 01:00, still
    // Tuesday in Midway.
    await expect(
      ask(db, "push", { today: day(3), now: at(2, 11) })
    ).resolves.toBeDefined();
    await expect(
      ask(db, "easy", { today: day(1), now: at(2, 1) })
    ).resolves.toBeDefined();
  });
});

describe("a cheer", () => {
  const cheer = (db, uid, to, extra = {}) =>
    weeks.cheer({
      db,
      uid,
      spaceId: SPACE,
      to,
      today: TODAY,
      now: NOW,
      ...extra,
    });
  const event = (db, uid, on = TODAY) =>
    db.data.get(`goalSpaces/${SPACE}/events/cheer_${uid}_${on}`);

  it("is one document a member a day, whoever cheers, each once", async () => {
    const db = circle(["ana", "ben", "cat"]);
    await expect(cheer(db, "ben", ["ana"])).resolves.toEqual({
      cheered: ["ana"],
      already: [],
    });
    await expect(cheer(db, "ben", ["ana"])).resolves.toEqual({
      cheered: [],
      already: ["ana"],
    });
    await cheer(db, "cat", ["ana"], { now: NOW + 5 });
    // The two fields account deletion clears: the person cheered is `uid`,
    // and the people who did are `supporterIds`.
    expect(event(db, "ana")).toEqual({
      uid: "ana",
      kind: "cheered",
      text: null,
      weekKey: null,
      supporterIds: ["ben", "cat"],
      createdAt: NOW + 5,
    });
    await cheer(db, "ben", ["ana"], { today: day(3), now: at(3) });
    expect(event(db, "ana", day(3)).supporterIds).toEqual(["ben"]);
  });

  it("goes to several at once, passing over one who has left or is across a block", async () => {
    const db = circle(["ana", "ben", "cat", "dan"], {
      "blocks/cat/users/ana": { at: 1 },
    });
    db.data.delete(`goalSpaces/${SPACE}/members/dan`);
    await expect(cheer(db, "ana", ["ben", "cat", "dan"])).resolves.toEqual({
      cheered: ["ben"],
      already: [],
    });
    expect(event(db, "cat")).toBeUndefined();
    expect(event(db, "dan")).toBeUndefined();
  });

  it("is refused across a block either way, to someone who has left, and from outside", async () => {
    const db = circle(["ana", "ben"], { "blocks/ana/users/ben": { at: 1 } });
    await expect(cheer(db, "ana", ["ben"])).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(cheer(db, "ben", ["ana"])).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(cheer(db, "ana", ["zoe"])).rejects.toMatchObject({
      code: "failed-precondition",
    });
    await expect(cheer(db, "mal", ["ana"])).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect([...db.data.keys()].some((p) => p.includes("/events/"))).toBe(false);
  });

  it("is not sent to a restricted account, and says no more than that it cannot be", async () => {
    const db = circle(["ana", "ben"], {
      "globalRestrictedUids/ben": { at: 1 },
    });
    await expect(cheer(db, "ana", ["ben"])).rejects.toMatchObject({
      code: "failed-precondition",
      message: "no longer a member",
    });
    expect(event(db, "ben")).toBeUndefined();
  });

  it("is not for yourself, nobody, or more people than a Circle holds", async () => {
    const db = circle(["ana", "ben"]);
    const crowd = Array.from({ length: 8 }, (_, i) => `m${i}`);
    for (const to of [["ana"], ["ben", "ana"], [], null, "ben", ["a/b"], crowd])
      await expect(cheer(db, "ana", to)).rejects.toMatchObject({
        code: "invalid-argument",
      });
  });

  it("is not written to or from an account being deleted", async () => {
    const db = circle(["ana", "ben"], {
      "accountDeletionRequests/ben": { status: ledger.STATUS.RUNNING },
    });
    await expect(cheer(db, "ana", ["ben"])).rejects.toMatchObject({
      code: "failed-precondition",
    });
    await expect(cheer(db, "ben", ["ana"])).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });
});

describe("the sessions a week asks for", () => {
  const planned = (profile, state) =>
    weeks.circlePlanned(profile, state, MONDAY, TODAY);

  it("counts the runs a week someone set themselves when no plan holds their runs", () => {
    expect(planned(plan([1, 3], 3), { runDays: [] })).toBe(5);
    expect(planned(plan([], 0), null)).toBe(0);
  });

  it("does not ask for a run taken out of a crowded week, nor ask for the target in its place", () => {
    const out = {
      id: "r1",
      date: day(4),
      dayIndex: 5,
      status: "skipped",
      skipReason: "crowded",
    };
    const kept = { id: "r2", date: day(5), dayIndex: 6, status: "planned" };
    expect(planned(plan([1], 4), { runDays: [out, kept] })).toBe(2);
    expect(planned(plan([1], 4), { runDays: [out] })).toBe(1);
  });

  it("does not ask for what an illness or an injury held off", () => {
    const three = plan([1, 3, 5], 3);
    expect(
      planned(three, {
        runDays: [],
        runPlan: { pause: { kind: "ill", since: day(1) } },
      })
    ).toBe(1);
    expect(
      planned(three, {
        runDays: [],
        runPlan: { pause: { kind: "stopped", since: day(1) } },
      })
    ).toBe(3);
  });
});
