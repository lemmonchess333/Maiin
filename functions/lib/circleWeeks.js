"use strict";

/**
 * A Circle's week (1 January 2027): which days each member trained, and how
 * many sessions their week asks for.
 *
 * WHAT IS STORED (server-written only; members read it, as they read each
 * other's names)
 *
 *   goalSpaces/{spaceId}/members/{uid}
 *       week: { weekKey, lifts: [7], runs: [7], planned }
 *           the member's current week, Monday first: how many lifts and how
 *           many runs they saved on each day, and the sessions their plan
 *           holds. Never a distance, a load, a time of day, a place or the
 *           name of a session, nor when it was counted: that is moments
 *           after a session was saved, and every member can read this.
 *       sharesWeek: false
 *           present only once the member has switched their days off. Their
 *           week is then not stored at all, so there is nothing to hide.
 *       status: { weekKey, value, at }
 *           what they said of their own week: on_track, push or easy.
 *   goalSpaces/{spaceId}/events/cheer_{uid}_{dayKey}
 *       { uid, kind: "cheered", supporterIds, text: null, weekKey: null,
 *       createdAt }: who cheered that member on that day, one document a
 *       member a day. `uid` is the member cheered and `supporterIds` the
 *       people who did, the two fields account deletion already clears from
 *       Circle events (goalSpaceCleanup.js, accountDeletionSocial.js).
 *
 * - The week is counted again from the member's saved sessions whenever one
 *   is saved, changed or deleted, never incremented, so a retried or doubled
 *   delivery stores the same week. Sessions count as the league and a
 *   Space's week count them (weekTally.tallySharedWeek): every saved
 *   workout, and every run the challenges would credit, without one typed
 *   into Apple Health.
 * - The week is the member's own Monday to Sunday, in their own timezone.
 *   One who has not trained yet this week still holds last week's, so the
 *   first member to open the Circle in a new week has it moved on for
 *   everyone (`refreshCircle`). No job does it.
 * - `planned` is the app's own count of their week (`circlePlanned`), pinned
 *   to the phone's by circleWeek.cross.test.ts.
 * - A restricted account shows nothing to anyone: its week and what it said
 *   of it come off. An account being deleted writes nothing. An ended Circle
 *   holds no week (`takeWeeksOff`, goalSpaceMembership.js).
 * - A cheer and a status reach other people, so a restricted account is
 *   refused both by the callable, and a cheer is refused across a block and
 *   to a restricted account.
 */

const admin = require("./adminSdk");
const { isDocumentId } = require("./documentId");
const { GoalSpaceError, assertNoBlockedPair } = require("./goalSpaceMembership");
const { isValidDateKey } = require("./challengeActivityWindow");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const {
  plannedInWeek,
  weekScheduleFor,
  weeklyRunTarget,
  dateForDayOfWeek,
} = require("./leaguePlanned");
const {
  addDays,
  currentWeek,
  tallySharedWeek,
  weekKeyOf,
} = require("./weekTally");

const DAY_MS = 86_400_000;

/** What a member can say of their own week. The app's copy is
 *  CIRCLE_STATUSES in src/features/goalSpace/goalSpaceTypes.ts. */
const CIRCLE_STATUSES = Object.freeze(["on_track", "push", "easy"]);

/** The people one tap can cheer: everyone else in a Circle of eight. */
const CHEER_MAX = 7;

/** A defensive bound on `supporterIds`. */
const SUPPORTERS_MAX = 16;

/** How far a phone's own day can stand from the server's: the widest zones
 *  are fourteen hours ahead and twelve behind. */
const DAY_WINDOW_MS = 36 * 60 * 60 * 1000;

/**
 * The most a week holds: the sessions of one kind on a day, and those
 * planned. A profile's runs a week is a number its owner writes, and the
 * phones draw a cell for each session, so an unbounded one would stop the
 * Circle opening for everyone in it. The app's copies are in
 * src/features/goalSpace/goalSpaceTypes.ts.
 */
const DAY_SESSIONS_MAX = 9;
const PLANNED_MAX = 21;

/** The most Circles one change of a week is written to. */
const CIRCLES_MAX = 50;

const WEEK_ACTIONS = Object.freeze(["refresh", "share", "status", "cheer"]);

const memberRef = (db, spaceId, uid) =>
  db.collection("goalSpaces").doc(spaceId).collection("members").doc(uid);

/** Whether an illness held this day's lifting off (`offOn().lifts`,
 *  src/lib/runPause.ts). */
function liftsHeldOff(programState, day) {
  const state = programState || {};
  const pause = state.runPlan && state.runPlan.pause;
  if (pause && typeof pause.since === "string" && day >= pause.since) {
    if (pause.kind === "ill") return true;
    if (pause.kind === "stopped") return false;
  }
  const spell = (Array.isArray(state.runsOff) ? state.runsOff : []).find(
    (s) => s && day >= s.from && day < s.until
  );
  return !!spell && spell.lifts === true;
}

/** Whether the plan had the runs off on any day of the week
 *  (`runsOffInWeek`, src/lib/runPause.ts). */
function runsHeldOff(programState, weekKey) {
  const state = programState || {};
  const pause = state.runPlan && state.runPlan.pause;
  if (
    pause &&
    (pause.kind === "stopped" || pause.kind === "ill") &&
    typeof pause.since === "string" &&
    weekKey >= weekKeyOf(pause.since)
  )
    return true;
  return (Array.isArray(state.runsOff) ? state.runsOff : []).some(
    (s) =>
      s &&
      isValidDateKey(s.from) &&
      isValidDateKey(s.until) &&
      weekKey >= weekKeyOf(s.from) &&
      weekKey < weekKeyOf(s.until)
  );
}

/** A run the person took out of a crowded week (`isNotThisWeek`,
 *  src/lib/scheduledRunStatus.ts). */
const takenOut = (runDay) =>
  !!runDay && runDay.status === "skipped" && runDay.skipReason === "crowded";

/**
 * The sessions a member's week asks for, as their own phone counts them
 * (src/lib/trainingWeek.ts): the league's count without its two exceptions,
 * since nobody here is scored. A run taken out of a crowded week is not
 * planned, and nor are the lifts an illness held off. Someone running with no
 * plan has the runs a week they set themselves, unless the runs are off.
 */
function circlePlanned(profile, programState, weekKey, todayKey) {
  const state = programState || {};
  const runDays = Array.isArray(state.runDays) ? state.runDays : [];
  const schedule = weekScheduleFor(profile).map((slot) =>
    slot &&
    typeof slot.day === "number" &&
    liftsHeldOff(state, dateForDayOfWeek(weekKey, slot.day))
      ? { ...slot, type: "rest" }
      : slot
  );
  const asked = { ...(profile || {}), weekSchedule: schedule };
  const count = (days) =>
    plannedInWeek(
      asked,
      { ...state, runDays: days },
      weekKey,
      weekKey,
      todayKey
    );
  const week = count(runDays.filter((day) => !takenOut(day)));
  const lifts = week.lifts ?? 0;
  if (week.runs !== null) return lifts + week.runs;
  const noPlannedRuns =
    !runsHeldOff(state, weekKey) && count(runDays).runs === null;
  return lifts + (noPlannedRuns ? Math.max(0, weeklyRunTarget(profile)) : 0);
}

/** A member's week as it is stored, from their profile, their plan and the
 *  sessions saved in it. Pure. */
function memberWeek({
  profile,
  programState,
  workouts,
  runs,
  weekKey,
  todayKey,
}) {
  const lifts = [];
  const ran = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekKey, i);
    const on = (list) => list.filter((session) => session.date === day);
    const tally = tallySharedWeek(on(workouts), on(runs));
    lifts.push(Math.min(tally.lifts, DAY_SESSIONS_MAX));
    ran.push(Math.min(tally.runs, DAY_SESSIONS_MAX));
  }
  return {
    weekKey,
    lifts,
    runs: ran,
    planned: Math.min(
      circlePlanned(profile, programState, weekKey, todayKey),
      PLANNED_MAX
    ),
  };
}

const sameWeek = (a, b) =>
  !!a &&
  a.weekKey === b.weekKey &&
  a.planned === b.planned &&
  String(a.lifts) === String(b.lifts) &&
  String(a.runs) === String(b.runs);

/**
 * Write `uid`'s current week onto their place in each of `spaceIds`, from
 * their saved sessions, in one transaction that also reads the Circles, the
 * places, the restriction and the deletion freeze. Takes the week off where
 * it may not be shown, and a restricted account's status with it. Resolves to
 * the Circles whose copy changed.
 */
async function writeMemberWeek(db, uid, spaceIds, { now = Date.now() } = {}) {
  const spaces = [...new Set(spaceIds)].filter(isDocumentId);
  if (!isDocumentId(uid) || spaces.length === 0) return [];
  const user = db.collection("users").doc(uid);
  return db.runTransaction(async (tx) => {
    const [profileSnap, planSnap, restricted, live, spaceSnaps, memberSnaps] =
      await Promise.all([
        tx.get(user),
        tx.get(user.collection("programState").doc("current")),
        tx.get(db.collection("globalRestrictedUids").doc(uid)),
        transactionAccountsLive({ firestore: db, tx, uids: [uid] }),
        Promise.all(
          spaces.map((id) => tx.get(db.collection("goalSpaces").doc(id)))
        ),
        Promise.all(spaces.map((id) => tx.get(memberRef(db, id, uid)))),
      ]);
    if (!live || !profileSnap.exists) return [];
    const profile = profileSnap.data() || {};
    const { weekKey, today } = currentWeek(profile.timezone, now);
    const inWeek = (kind) =>
      user
        .collection(kind)
        .where("date", ">=", weekKey)
        .where("date", "<", addDays(weekKey, 7));
    const [workouts, runs] = await Promise.all([
      tx.get(inWeek("workouts")),
      tx.get(inWeek("runs")),
    ]);
    const week = memberWeek({
      profile,
      programState: planSnap.exists ? planSnap.data() : null,
      workouts: workouts.docs.map((d) => d.data()),
      runs: runs.docs.map((d) => d.data()),
      weekKey,
      todayKey: today,
    });
    const changed = [];
    spaces.forEach((spaceId, i) => {
      if (!memberSnaps[i].exists) return;
      const member = memberSnaps[i].data() || {};
      const shown =
        !restricted.exists &&
        member.sharesWeek !== false &&
        spaceSnaps[i].exists &&
        (spaceSnaps[i].data() || {}).active === true;
      if (!shown) {
        const off = {};
        if (member.week) off.week = admin.firestore.FieldValue.delete();
        if (restricted.exists && member.status)
          off.status = admin.firestore.FieldValue.delete();
        if (Object.keys(off).length === 0) return;
        tx.update(memberRef(db, spaceId, uid), off);
        changed.push(spaceId);
        return;
      }
      if (sameWeek(member.week, week)) return;
      tx.update(memberRef(db, spaceId, uid), { week });
      changed.push(spaceId);
    });
    return changed;
  });
}

/** The Circles `uid` is in, from their own list of them (the journey links
 *  the membership callables keep, each named for its Circle). */
async function joinedCircleIds(db, uid) {
  const links = await db
    .collection("users")
    .doc(uid)
    .collection("journeys")
    .limit(CIRCLES_MAX)
    .get();
  return links.docs.map((d) => d.id);
}

/**
 * For a session trigger: `uid`'s week in every Circle they are in, counted
 * again. Only a week near now can be the one shown, so an older session
 * corrected reads nothing. Someone in no Circle costs one query.
 */
async function refreshMemberCircles(
  db,
  uid,
  activityDays,
  { now = Date.now() } = {}
) {
  const near = (activityDays || []).some(
    (day) =>
      isValidDateKey(day) &&
      Math.abs(now - Date.parse(`${day}T00:00:00Z`)) <= 8 * DAY_MS
  );
  if (!uid || !near) return { changed: 0 };
  return syncMemberCircles(db, uid, { now });
}

/** `uid`'s week in every Circle they are in, counted again: a restriction
 *  set takes it off all of them, and one lifted puts it back. */
async function syncMemberCircles(db, uid, { now = Date.now() } = {}) {
  const spaceIds = await joinedCircleIds(db, uid);
  const changed = await writeMemberWeek(db, uid, spaceIds, { now });
  return { changed: changed.length };
}

/** The Circle and the caller's place in it, read in `tx`; refuses someone
 *  who is not in it, and an ended Circle. */
async function readPlace({ tx, db, spaceId, uid }) {
  const [space, member] = await Promise.all([
    tx.get(db.collection("goalSpaces").doc(spaceId)),
    tx.get(memberRef(db, spaceId, uid)),
  ]);
  if (!member.exists) {
    throw new GoalSpaceError("permission-denied", "not a member");
  }
  if (!space.exists || (space.data() || {}).active !== true) {
    throw new GoalSpaceError("failed-precondition", "circle has ended");
  }
  return member.data() || {};
}

function assertSpaceId(spaceId) {
  if (!isDocumentId(spaceId)) {
    throw new GoalSpaceError("invalid-argument", "spaceId required");
  }
}

/** The caller's own day, which the server checks and never works out again:
 *  a phone that has travelled is a day ahead of the zone it last saved. */
function assertDay(today, now) {
  if (
    !isValidDateKey(today) ||
    Math.abs(now - (Date.parse(`${today}T00:00:00Z`) + DAY_MS / 2)) >
      DAY_WINDOW_MS
  ) {
    throw new GoalSpaceError("invalid-argument", "today is not the day it is");
  }
}

/**
 * Move on the week of every member still holding an older one, and give one
 * to anyone without, for a member who has opened the Circle. Each member's
 * week is their own, so one it is still Sunday for keeps last week's.
 */
async function refreshCircle({ db, uid, spaceId, now = Date.now() }) {
  assertSpaceId(spaceId);
  await db.runTransaction((tx) => readPlace({ tx, db, spaceId, uid }));
  const members = await db
    .collection("goalSpaces")
    .doc(spaceId)
    .collection("members")
    .get();
  const due = [];
  for (const doc of members.docs) {
    const member = doc.data() || {};
    if (member.sharesWeek === false) continue;
    const held = member.week && member.week.weekKey;
    // No zone is a week ahead of the server's: a week starting later than
    // this one's Monday in the earliest zone cannot be out of date.
    const newest = weekKeyOf(
      new Date(now + 14 * 60 * 60 * 1000).toISOString().slice(0, 10)
    );
    if (held !== newest) due.push(doc.id);
  }
  const changed = await Promise.all(
    due.map((memberUid) => writeMemberWeek(db, memberUid, [spaceId], { now }))
  );
  return { changed: changed.filter((spaces) => spaces.length > 0).length };
}

/** Show the caller's days in this Circle, or take them off it. */
async function setSharing({ db, uid, spaceId, shares, now = Date.now() }) {
  assertSpaceId(spaceId);
  if (typeof shares !== "boolean") {
    throw new GoalSpaceError("invalid-argument", "shares must be true or false");
  }
  const { FieldValue } = admin.firestore;
  await db.runTransaction(async (tx) => {
    await readPlace({ tx, db, spaceId, uid });
    tx.update(
      memberRef(db, spaceId, uid),
      shares
        ? { sharesWeek: FieldValue.delete() }
        : { sharesWeek: false, week: FieldValue.delete() }
    );
  });
  if (shares) await writeMemberWeek(db, uid, [spaceId], { now });
  return { shares };
}

/**
 * Say how the caller's week is going, or take it back with null. Resolves to
 * the other members to tell: everyone when they have just asked for a push,
 * nobody otherwise.
 */
async function setStatus({
  db,
  uid,
  spaceId,
  status,
  today,
  now = Date.now(),
}) {
  assertSpaceId(spaceId);
  assertDay(today, now);
  if (status !== null && !CIRCLE_STATUSES.includes(status)) {
    throw new GoalSpaceError("invalid-argument", "unknown status");
  }
  const weekKey = weekKeyOf(today);
  const asksNow = await db.runTransaction(async (tx) => {
    const member = await readPlace({ tx, db, spaceId, uid });
    const held =
      member.status && member.status.weekKey === weekKey
        ? member.status.value
        : null;
    if (held === status) return false;
    tx.update(memberRef(db, spaceId, uid), {
      status:
        status === null
          ? admin.firestore.FieldValue.delete()
          : { weekKey, value: status, at: now },
    });
    return status === "push";
  });
  if (!asksNow) return { weekKey, tell: [] };
  const members = await db
    .collection("goalSpaces")
    .doc(spaceId)
    .collection("members")
    .get();
  return { weekKey, tell: members.docs.map((d) => d.id).filter((id) => id !== uid) };
}

/** Cheer one member for the day: who did is kept once. */
async function cheerOne({ db, uid, spaceId, toUid, today, now }) {
  return db.runTransaction(async (tx) => {
    const ref = db
      .collection("goalSpaces")
      .doc(spaceId)
      .collection("events")
      .doc(`cheer_${toUid}_${today}`);
    const [, to, event, restricted, live] = await Promise.all([
      readPlace({ tx, db, spaceId, uid }),
      tx.get(memberRef(db, spaceId, toUid)),
      tx.get(ref),
      tx.get(db.collection("globalRestrictedUids").doc(toUid)),
      transactionAccountsLive({ firestore: db, tx, uids: [uid, toUid] }),
      assertNoBlockedPair({ tx, firestore: db, uid, memberUids: [toUid] }),
    ]);
    if (!to.exists || restricted.exists || !live) {
      throw new GoalSpaceError("failed-precondition", "no longer a member");
    }
    const held = event.exists ? event.data().supporterIds : null;
    const supporterIds = (Array.isArray(held) ? held : []).filter(
      (id) => typeof id === "string"
    );
    if (supporterIds.includes(uid) || supporterIds.length >= SUPPORTERS_MAX)
      return false;
    tx.set(ref, {
      uid: toUid,
      kind: "cheered",
      text: null,
      weekKey: null,
      supporterIds: [...supporterIds, uid],
      createdAt: now,
    });
    return true;
  });
}

/**
 * Cheer members on, each once a day. Resolves to the ones cheered now, who
 * are told, and the ones who already were. Asked for several, one who has
 * left or is across a block is passed over; asked for one, that is the
 * answer.
 */
async function cheer({ db, uid, spaceId, to, today, now = Date.now() }) {
  assertSpaceId(spaceId);
  assertDay(today, now);
  const uids = [...new Set(Array.isArray(to) ? to : [])];
  if (
    uids.length === 0 ||
    uids.length > CHEER_MAX ||
    !uids.every(isDocumentId)
  ) {
    throw new GoalSpaceError("invalid-argument", "who to cheer is missing");
  }
  if (uids.includes(uid)) {
    throw new GoalSpaceError("invalid-argument", "cannot cheer yourself");
  }
  const cheered = [];
  const already = [];
  let refusal = null;
  await Promise.all(
    uids.map(async (toUid) => {
      try {
        const isNew = await cheerOne({ db, uid, spaceId, toUid, today, now });
        (isNew ? cheered : already).push(toUid);
      } catch (err) {
        if (!(err instanceof GoalSpaceError)) throw err;
        refusal = err;
      }
    })
  );
  if (refusal && cheered.length === 0 && already.length === 0) throw refusal;
  return { cheered: cheered.sort(), already: already.sort() };
}

module.exports = {
  CIRCLE_STATUSES,
  CHEER_MAX,
  DAY_SESSIONS_MAX,
  PLANNED_MAX,
  WEEK_ACTIONS,
  circlePlanned,
  memberWeek,
  writeMemberWeek,
  refreshMemberCircles,
  syncMemberCircles,
  refreshCircle,
  setSharing,
  setStatus,
  cheer,
};
