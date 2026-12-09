// The weekly fell-behind check grades each person's own Monday-to-Sunday
// week (K4, engine audit 2026-11). It ran once at Monday 05:00 UTC, which is
// 21:00 on Sunday in Los Angeles: a run later that evening never counted, and
// the week could be flagged as fallen behind before it was over. The recap
// push graded the UTC week too, which at 09:00 on a Sydney Monday is still the
// week before last.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const fellBehindWeek = require("../lib/fellBehindWeek");
const jobRuns = require("../lib/jobRuns");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const fns = require("../index");
const admin = require("../lib/adminSdk");
const db = admin.firestore();

// Monday 16 November 2026. London is on UTC, Los Angeles on UTC-8 and
// Sydney on UTC+11.
const LAST_WEEK = {
  weekStart: "2026-11-09",
  weekEnd: "2026-11-15",
  weekKey: "2026-11-09",
};
const at = (iso) => Date.parse(iso);

describe("the week a person's Monday grades", () => {
  it("is graded at 05:00 on their own Monday, not on UTC's", () => {
    const { weekDueForGrading } = fellBehindWeek;
    // 05:00 UTC on Monday: London's Monday, Sunday 21:00 in Los Angeles.
    expect(
      weekDueForGrading(at("2026-11-16T05:00:00Z"), "Europe/London")
    ).toEqual(LAST_WEEK);
    expect(
      weekDueForGrading(at("2026-11-16T05:00:00Z"), "America/Los_Angeles")
    ).toBeNull();
    expect(
      weekDueForGrading(at("2026-11-16T13:00:00Z"), "America/Los_Angeles")
    ).toEqual(LAST_WEEK);
    // Sydney's Monday 05:00 is Sunday 18:00 in UTC.
    expect(
      weekDueForGrading(at("2026-11-15T18:00:00Z"), "Australia/Sydney")
    ).toEqual(LAST_WEEK);
    expect(
      weekDueForGrading(at("2026-11-16T05:00:00Z"), "Australia/Sydney")
    ).toBeNull();
  });

  it("goes by UTC for someone with no time zone, or one that is not one", () => {
    const { weekDueForGrading } = fellBehindWeek;
    for (const zone of [null, undefined, "", "Not/AZone"]) {
      expect(weekDueForGrading(at("2026-11-16T05:00:00Z"), zone)).toEqual(
        LAST_WEEK
      );
      expect(weekDueForGrading(at("2026-11-16T06:00:00Z"), zone)).toBeNull();
    }
  });

  it("grades every zone once across the job's Sunday and Monday hours, each its own last week", () => {
    const zones = [
      "Pacific/Kiritimati", // UTC+14
      "Pacific/Chatham", // UTC+13:45
      "Pacific/Auckland",
      "Australia/Sydney",
      "Australia/Adelaide", // UTC+10:30
      "Asia/Kathmandu", // UTC+5:45
      "Asia/Kolkata", // UTC+5:30
      "Europe/London",
      "America/St_Johns", // UTC-3:30
      "America/New_York",
      "America/Los_Angeles",
      "Pacific/Marquesas", // UTC-9:30
      "Pacific/Honolulu",
      "Pacific/Pago_Pago", // UTC-11
      "Etc/GMT+12", // UTC-12
    ];
    // "0 * * * 0,1": the top of every UTC hour of Sunday 15 and Monday 16.
    const hours = Array.from({ length: 48 }, (_, h) =>
      Date.UTC(2026, 10, 15, h)
    );
    for (const zone of zones) {
      const graded = hours
        .map((ms) => fellBehindWeek.weekDueForGrading(ms, zone))
        .filter(Boolean);
      expect(graded, zone).toEqual([LAST_WEEK]);
    }
  });

  it("is the recap's week too: Sydney's 09:00 on Monday is Sunday in UTC", () => {
    const recapHour = at("2026-11-15T22:00:00Z");
    expect(
      fellBehindWeek.priorLocalWeekRange(recapHour, "Australia/Sydney")
    ).toEqual(LAST_WEEK);
    // The UTC week, which the recap graded until now, is the week before.
    expect(fellBehindWeek.priorWeekUtcRange(recapHour).weekKey).toBe(
      "2026-11-02"
    );
  });
});

describe("the scheduled check", () => {
  const PROGRAM = (uid) => `users/${uid}/programState/current`;
  const racer = (timezone) => ({
    timezone,
    runMode: "race_prep",
    weeklyRunDaysTarget: 3,
    lastActiveAt: admin.firestore.Timestamp.fromDate(
      new Date("2026-11-15T12:00:00Z")
    ),
  });
  const run = (date) => ({ date, distance: 5000, duration: 1800 });
  let firestore;

  beforeEach(() => {
    firestore = memoryFirestore({
      "users/london": racer("Europe/London"),
      [PROGRAM("london")]: { runPlan: { mode: "race_prep" } },
      "users/london/runs/r1": run("2026-11-10"),
      "users/la": racer("America/Los_Angeles"),
      [PROGRAM("la")]: { runPlan: { mode: "race_prep" } },
      // One run by Sunday afternoon; two more that evening, after 21:00.
      "users/la/runs/r1": run("2026-11-10"),
    });
    vi.spyOn(db, "doc").mockImplementation(firestore.doc);
    vi.spyOn(db, "collection").mockImplementation(firestore.collection);
    // The run record has its own tests, and the guard reads a lock.
    vi.spyOn(jobRuns, "recordJobRun").mockImplementation((_db, _name, job) =>
      job()
    );
    vi.spyOn(
      accountDeletionLocks,
      "shouldSystemWriteProceed"
    ).mockResolvedValue(true);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const flag = (uid) =>
    (firestore.data.get(PROGRAM(uid)) || {}).pendingFellBehindPrompt;

  it("leaves a week alone until it is over where the person lives", async () => {
    vi.setSystemTime(new Date("2026-11-16T05:00:00Z"));
    await fns.weeklyFellBehindCheck.run();
    expect(flag("london")).toMatchObject({
      weekKey: "2026-11-09",
      realRunCount: 1,
      weeklyTarget: 3,
    });
    // Sunday 21:00 in Los Angeles: the week has three hours left.
    expect(flag("la")).toBeUndefined();

    firestore.data.set("users/la/runs/r2", run("2026-11-15"));
    firestore.data.set("users/la/runs/r3", run("2026-11-15"));
    vi.setSystemTime(new Date("2026-11-16T13:00:00Z"));
    await fns.weeklyFellBehindCheck.run();
    // Three of three, counted on Monday morning there.
    expect(flag("la")).toBeUndefined();
    // London was graded at its own 05:00 and is not graded again.
    expect(flag("london")).toMatchObject({ weekKey: "2026-11-09" });
  });

  it("grades a person behind at 05:00 on their Monday", async () => {
    vi.setSystemTime(new Date("2026-11-16T13:00:00Z"));
    await fns.weeklyFellBehindCheck.run();
    expect(flag("la")).toMatchObject({
      weekKey: "2026-11-09",
      realRunCount: 1,
      weeklyTarget: 3,
    });
    // 13:00 in London: not its hour.
    expect(flag("london")).toBeUndefined();
  });
});
