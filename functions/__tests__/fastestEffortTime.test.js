/**
 * A fastest-5K challenge takes the run's own 5 km time: the best effort the
 * app saved and shows for that run, not the whole run's clock. A run that
 * kept none (a treadmill, a typed-in run) or one that cannot be right counts
 * by its whole time.
 *
 * The figure is worked out in four places, and each is driven here through
 * its real trigger: a run saved, a challenge joined afterwards, a run whose
 * track changed, and a run deleted, which rebuilds the best from the rest.
 * index.js takes its `db` as it loads, so the in-memory Firestore is put in
 * place first, as runCropTriggers.test.js does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const admin = require("../lib/adminSdk");
const {
  memoryFirestore,
  increment,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");

const { Timestamp, FieldPath } = admin.firestore;
const RealFieldValue = admin.firestore.FieldValue;
const FieldValue = new Proxy(RealFieldValue, {
  get: (target, key) =>
    key === "increment"
      ? increment
      : key === "delete"
        ? fieldDelete
        : Reflect.get(target, key),
});
const memoryDb = memoryFirestore({});
Object.defineProperty(admin, "firestore", {
  configurable: true,
  get: () =>
    Object.assign(() => memoryDb, { FieldValue, Timestamp, FieldPath }),
});
const fns = require("../index");
const deletion = require("../lib/accountDeletionLocks");

const UID = "ann";
const DAY = "2020-03-10";
const CHALLENGE = "fast-5k-2020-03";
const PARTICIPANT = `challenges/${CHALLENGE}/participants/${UID}`;

const seed = (path, data) => memoryDb.data.set(path, structuredClone(data));
const standing = () => memoryDb.data.get(PARTICIPANT);
const context = (params) => ({ params, timestamp: new Date().toISOString() });
const effort = (time, distance = 5000) => ({ distance, time, label: "x" });
/** 10 km in 50:00 with a 24:20 five kilometres inside it. */
const TEN_K = {
  date: DAY,
  distance: 10_000,
  duration: 3000,
  bestEfforts: [effort(280, 1000), effort(1459.6), effort(3000, 10_000)],
};

beforeEach(() => {
  memoryDb.data.clear();
  for (const level of ["log", "warn", "error"])
    vi.spyOn(console, level).mockImplementation(() => {});
  vi.spyOn(deletion, "shouldSystemWriteProceed").mockResolvedValue(true);
  seed(`challenges/${CHALLENGE}`, {
    type: "monthly",
    metric: "fastest_effort",
    targetDistance: 5000,
    tiers: { bronze: 2100, silver: 1800, gold: 1500 },
    startDate: new Date("2020-03-01T00:00:00Z"),
    endDate: new Date("2020-04-01T00:00:00Z"),
  });
  join();
});

afterEach(() => vi.restoreAllMocks());

function join() {
  seed(PARTICIPANT, { joinedAt: "2020-03-01T00:00:00.000Z", currentValue: 0 });
}

const joinEvent = () =>
  fns.onChallengeParticipantCreated.run(
    { data: () => standing(), ref: memoryDb.doc(PARTICIPANT) },
    {
      ...context({ challengeId: CHALLENGE, uid: UID }),
      timestamp: "2020-03-15T10:00:00.000Z",
    }
  );

async function save(id, run) {
  const path = `users/${UID}/runs/${id}`;
  seed(path, run);
  await fns.onRunCreated.run(
    { data: () => run, ref: memoryDb.doc(path) },
    context({ uid: UID, runId: id })
  );
}

async function change(id, after) {
  const path = `users/${UID}/runs/${id}`;
  const before = memoryDb.data.get(path);
  seed(path, after);
  await fns.onRunUpdated.run(
    {
      before: { data: () => before },
      after: { data: () => after, ref: memoryDb.doc(path) },
    },
    context({ uid: UID, runId: id })
  );
}

async function remove(id) {
  const path = `users/${UID}/runs/${id}`;
  const run = memoryDb.data.get(path);
  memoryDb.data.delete(path);
  await fns.onRunDeleted.run(
    { data: () => run, ref: memoryDb.doc(path) },
    context({ uid: UID, runId: id })
  );
}

/** [what the run is, the run, the seconds it counts for]. */
const RUNS = [
  ["a longer run, by the 5 km inside it", TEN_K, 1460],
  [
    "a run a little over 5 km, without the extra metres",
    {
      date: DAY,
      distance: 5300,
      duration: 1560,
      bestEfforts: [effort(1470)],
    },
    1470,
  ],
  [
    "a run that kept no efforts, by its whole time",
    { date: DAY, distance: 5000, duration: 1700, bestEfforts: [] },
    1700,
  ],
  [
    "one whose saved effort is longer than the run, by its whole time",
    { date: DAY, distance: 5000, duration: 1700, bestEfforts: [effort(1800)] },
    1700,
  ],
  [
    "one whose saved effort no runner could make, by its whole time",
    { date: DAY, distance: 5000, duration: 1700, bestEfforts: [effort(200)] },
    1700,
  ],
];

describe("the time a run counts for in a fastest 5K", () => {
  it.each(RUNS)("as it is saved: %s", async (_what, run, seconds) => {
    await save("a", run);
    expect(standing().currentValue).toBe(seconds);
  });

  it.each(RUNS)("on joining later: %s", async (_what, run, seconds) => {
    seed(`users/${UID}/runs/a`, run);
    await joinEvent();
    expect(standing().currentValue).toBe(seconds);
  });

  it.each(RUNS)("after its track changed: %s", async (_what, run, seconds) => {
    await save("a", { date: DAY, distance: 12_000, duration: 3900 });
    await change("a", run);
    expect(standing().currentValue).toBe(seconds);
  });

  it.each(RUNS)("when a faster one goes: %s", async (_what, run, seconds) => {
    await save("a", run);
    await save("fast", { date: DAY, distance: 5000, duration: 1200 });
    expect(standing().currentValue).toBe(1200);
    await remove("fast");
    expect(standing().currentValue).toBe(seconds);
  });

  it("earns the medal that time is worth", async () => {
    await save("a", TEN_K);
    expect(standing()).toMatchObject({
      currentValue: 1460,
      tierAchieved: "gold",
    });
  });

  it("still takes nothing from a run short of the distance", async () => {
    await save("a", {
      date: DAY,
      distance: 4900,
      duration: 1500,
      bestEfforts: [effort(1450)],
    });
    expect(standing().currentValue).toBe(0);
  });

  it("follows an effort that changed while the run's length did not", async () => {
    await save("a", TEN_K);
    await change("a", { ...TEN_K, bestEfforts: [effort(1600)] });
    expect(standing().currentValue).toBe(1600);
  });
});
