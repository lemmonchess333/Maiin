/**
 * Integration: the real dailyJobWatch export, over records the real
 * recordJobRun wrote to the emulator, emails the owner about the jobs that
 * failed and records its own run. Only Resend is answered here.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const suite = EMULATOR_HOST ? describe : describe.skip;

let db;
let dailyJobWatch;
let recordJobRun;
let WATCHED_JOBS;

beforeAll(() => {
  if (!EMULATOR_HOST) return;
  ({ dailyJobWatch } = require("../../index"));
  ({ recordJobRun } = require("../../lib/jobRuns"));
  ({ WATCHED_JOBS } = require("../../lib/jobWatch"));
  db = require("../../lib/adminSdk").firestore();
});

suite("the morning check of the scheduled jobs", () => {
  // The database is shared, and jobRuns.test.js leaves a failure in it that
  // the check has not told anyone about.
  beforeEach(async () => {
    const records = await db.collection("jobRuns").get();
    await Promise.all(records.docs.map((doc) => doc.ref.delete()));
  });
  afterEach(() => vi.unstubAllGlobals());

  const allWell = () =>
    Promise.all(
      Object.keys(WATCHED_JOBS).map((name) =>
        recordJobRun(db, name, async () => ({ users: 1 }))
      )
    );
  const stubResend = () => {
    const sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options) => {
        expect(url).toBe("https://api.resend.com/emails");
        sent.push(JSON.parse(options.body));
        return { ok: true };
      })
    );
    return sent;
  };
  const own = async () => (await db.doc("jobRuns/dailyJobWatch").get()).data();

  it("sends nothing when every job ran", async () => {
    await allWell();
    const sent = stubResend();
    await dailyJobWatch.run({});
    expect(sent).toEqual([]);
    expect(await own()).toMatchObject({
      lastOutcome: "ok",
      lastSummary: { problems: [], missingSince: {} },
    });
  });

  it("emails the owner about the job that failed", async () => {
    await allWell();
    await recordJobRun(db, "trialReminderSweep", async () => {
      throw new Error("RevenueCat said 401");
    }).catch(() => {});
    const sent = stubResend();
    await dailyJobWatch.run({});
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe(
      "A Tropos server job needs a look: trialReminderSweep"
    );
    expect(sent[0].text).not.toContain("401");
    expect((await own()).lastSummary.problems).toEqual([
      "trialReminderSweep: failed",
    ]);
  });

  it("emails about a failure a later run got over, once", async () => {
    await allWell();
    await recordJobRun(db, "trialReminderSweep", async () => {
      throw new Error("RevenueCat said 401");
    }).catch(() => {});
    // The next hour was well, and one person's email failed in another job.
    await recordJobRun(db, "trialReminderSweep", async () => ({ emailed: 1 }));
    await recordJobRun(db, "hourlyEmailSweep", async () => ({
      "weekly:sent": 4,
      "weekly:error": 1,
    }));
    const sent = stubResend();
    await dailyJobWatch.run({});
    await dailyJobWatch.run({});
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toMatch(
      /^trialReminderSweep, .* failed on .* It has finished a run since\./m
    );
    expect(sent[0].text).toMatch(/^hourlyEmailSweep, .* with 1 failure\./m);
  });
});
