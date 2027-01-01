/**
 * Integration: a Circle's week against the real database (the Firestore
 * emulator), where its transactions, its field removals and its queries are
 * Firestore's own. What each rule decides is in ../circleWeeks.test.js.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const suite = EMULATOR_HOST ? describe : describe.skip;

let db;
let circleWeeks;
let weekTally;

const SPACE = "circle-week-space";
const SAM = "circle-week-sam";
const MAYA = "circle-week-maya";

// A Wednesday at noon UTC, so the week and its days stand still.
const NOW = Date.parse("2027-01-06T12:00:00Z");
const TODAY = "2027-01-06";

beforeAll(() => {
  if (!EMULATOR_HOST) return;
  require("../../index"); // starts the Admin SDK, as a deployed function does
  circleWeeks = require("../../lib/circleWeeks");
  weekTally = require("../../lib/weekTally");
  db = require("../../lib/adminSdk").firestore();
});

const place = (uid) => db.doc(`goalSpaces/${SPACE}/members/${uid}`);
const weekOf = async (uid) => (await place(uid).get()).data().week;

async function lift(uid, id, date) {
  await db.doc(`users/${uid}/workouts/${id}`).set({
    date,
    exercises: [
      { name: "Squat", sets: [{ reps: 5, weightKg: 80, completed: true }] },
    ],
    createdAt: Date.parse(`${date}T09:00:00Z`),
  });
}

suite("a Circle's week, on the real database", () => {
  beforeEach(async () => {
    await db.recursiveDelete(db.doc(`goalSpaces/${SPACE}`));
    for (const uid of [SAM, MAYA]) {
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await db
        .doc(`users/${uid}`)
        .set({ timezone: "UTC", weeklyWorkoutsTarget: 3 });
      await db.doc(`users/${uid}/journeys/${SPACE}`).set({
        id: SPACE,
        goalSpaceId: SPACE,
      });
      await place(uid).set({ uid, displayName: uid, joinedAt: NOW });
    }
    await db.doc(`goalSpaces/${SPACE}`).set({ ownerId: SAM, active: true });
  });

  it("a saved lift is in the member's week, and out of it once deleted", async () => {
    await lift(SAM, "w1", TODAY);
    await circleWeeks.syncMemberCircles(db, SAM, { now: NOW });
    expect(await weekOf(SAM)).toMatchObject({
      weekKey: weekTally.weekKeyOf(TODAY),
      lifts: [0, 0, 1, 0, 0, 0, 0],
      runs: [0, 0, 0, 0, 0, 0, 0],
    });

    await db.doc(`users/${SAM}/workouts/w1`).delete();
    await circleWeeks.syncMemberCircles(db, SAM, { now: NOW });
    expect((await weekOf(SAM)).lifts).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // Nobody else's place is touched.
    expect(await weekOf(MAYA)).toBeUndefined();
  });

  it("the first look brings every member's week up to date", async () => {
    await lift(MAYA, "w1", "2027-01-04");
    await circleWeeks.refreshCircle({ db, uid: SAM, spaceId: SPACE, now: NOW });
    expect((await weekOf(MAYA)).lifts).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect((await weekOf(SAM)).lifts).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("days switched off are taken out of the document, and stay out", async () => {
    await lift(SAM, "w1", TODAY);
    await circleWeeks.syncMemberCircles(db, SAM, { now: NOW });
    await circleWeeks.setSharing({
      db,
      uid: SAM,
      spaceId: SPACE,
      shares: false,
      now: NOW,
    });
    await circleWeeks.syncMemberCircles(db, SAM, { now: NOW });
    const hidden = (await place(SAM).get()).data();
    expect(hidden.sharesWeek).toBe(false);
    expect(hidden).not.toHaveProperty("week");

    await circleWeeks.setSharing({
      db,
      uid: SAM,
      spaceId: SPACE,
      shares: true,
      now: NOW,
    });
    const shown = (await place(SAM).get()).data();
    expect(shown).not.toHaveProperty("sharesWeek");
    expect(shown.week.lifts).toEqual([0, 0, 1, 0, 0, 0, 0]);
  });

  it("two cheers at once for one member keep one document and both givers", async () => {
    const LEE = "circle-week-lee";
    await place(LEE).set({ uid: LEE, displayName: "Lee", joinedAt: NOW });
    await lift(MAYA, "w1", TODAY);
    await circleWeeks.syncMemberCircles(db, MAYA, { now: NOW });
    await Promise.all(
      [SAM, LEE].map((uid) =>
        circleWeeks.cheer({
          db,
          uid,
          spaceId: SPACE,
          to: [MAYA],
          today: TODAY,
          now: NOW,
        })
      )
    );
    const cheers = await db.collection(`goalSpaces/${SPACE}/events`).get();
    expect(cheers.docs.map((d) => d.id)).toEqual([`cheer_${MAYA}_${TODAY}`]);
    expect([...cheers.docs[0].data().supporterIds].sort()).toEqual([LEE, SAM]);
  });
});
