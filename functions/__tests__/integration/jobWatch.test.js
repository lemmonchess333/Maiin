/**
 * Integration: the real dailyJobWatch export, over records the real
 * recordJobRun wrote to the emulator, emails the owner about the one job
 * that failed and records its own run. Only Resend is answered here.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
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
  ({ dailyJobWatch } = require("../../jobWatch"));
  ({ recordJobRun } = require("../../lib/jobRuns"));
  ({ WATCHED_JOBS } = require("../../lib/jobWatch"));
  db = require("../../lib/adminSdk").firestore();
});

suite("the morning check of the scheduled jobs", () => {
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
});
