"use strict";

/**
 * What a moderator's decision says to the person it was about, and to the
 * people who reported it.
 *
 * The person it was about has one row in their notifications and no push:
 * what was taken down, with the first few of their own words so they know
 * which, the rule in a few more, and how to ask for another look. It comes
 * from Tropos, names nobody, and never says that anyone reported it. Put
 * back, or lifted, the same row says that instead.
 *
 * Nobody is told of a decision about something reported for a reason in
 * URGENT_SUB_REASONS (reportTargets.js): someone may be being hurt, and the
 * person who wrote it may be the one hurting them, or the one who is hurt.
 * The moderation page says which it is before anything is pressed.
 *
 * The row's id is the thing's own, and it holds which decision it says, so
 * the same decision told again, by a retry or through another report of the
 * same thing, changes nothing.
 *
 * Whoever reported it has one quiet row too, once their report is settled:
 * that it was looked at, and whether it came down. It says what kind of
 * thing they reported and nothing else of it, or of who wrote it. For an
 * urgent reason it says only that it was looked at, and that something was
 * done when something was. A thing put back later is not told to them.
 */

const { createHash } = require("node:crypto");
const { isDocumentId } = require("./documentId");
const { PUT_BACK_DAYS, holdOn, targetPath } = require("./moderationHold");
const { isUrgentReport } = require("./reportTargets");
const { createNotification } = require("./socialFanout");
const { millisOf } = require("./socialPush");

const DECISION_TYPE = "moderation_decision";
const OUTCOME_TYPE = "report_outcome";
/** Not an account: the sender of a row from Tropos itself. */
const SENDER = "tropos-moderation";
const RESTRICTION_ROW = "moderation-restriction";

/** What a notification holds (identityResync.NOTIFICATION_MESSAGE_MAX). */
const MESSAGE_MAX = 200;
/** The most of someone's own words a row repeats. */
const WORDS_MAX = 32;

/** As long as a decision can be put back. */
const ASK_AGAIN = `Think we got this wrong? Email support@troposfit.com within ${PUT_BACK_DAYS} days and we’ll look again.`;

/** The rule, by the reason a moderator acted on, after "our rules on". A
 *  reason with none is only "our rules". */
const RULE_BY_SUB_REASON = Object.freeze({
  "Fake or misleading claims": "misleading posts",
  "Scam or phishing": "scams",
  "Sexual or explicit": "sexual content",
  "Hateful symbols or slurs": "hate",
  "Violent or graphic": "violence",
  "Promotes eating disorders": "harmful posts",
  Copyright: "other people’s work",
});
const RULE_BY_CATEGORY = Object.freeze({
  harassment: "harassment",
  spam: "spam",
  impersonation: "impersonation",
});

function rules({ category, subReason } = {}) {
  const rule = RULE_BY_SUB_REASON[subReason] || RULE_BY_CATEGORY[category];
  return rule ? `our rules on ${rule}` : "our rules";
}

/** What each kind is to the person who wrote it. */
const THEIRS = Object.freeze({
  activity: "your post",
  comment: "your comment",
  space_post: "your post",
  space_post_comment: "your comment",
  segment: "your segment",
});

/** The first few words of `text`, in quotes, in at most `room` characters;
 *  nothing when there are none or no room for them. */
function quoted(text, room) {
  const said = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  const most = Math.min(WORDS_MAX, room - " “”".length);
  if (!said || most < 8) return "";
  if (said.length <= most) return ` “${said}”`;
  let cut = "";
  // By what reads as one character, so an emoji is not split.
  for (const { segment } of new Intl.Segmenter("en").segment(said)) {
    if (cut.length + segment.length > most - 1) break;
    cut += segment;
  }
  const space = cut.lastIndexOf(" ");
  return ` “${(space > most / 2 ? cut.slice(0, space) : cut).trimEnd()}…”`;
}

/** `before`, their words, then `after`, in one row's length. */
const around = (before, words, after) =>
  `${before}${quoted(words, MESSAGE_MAX - before.length - after.length)}${after}`;

const takenDownMessage = ({ targetType, words, report }) =>
  around(
    `We took down ${THEIRS[targetType]}`,
    words,
    `. It broke ${rules(report)}. ${ASK_AGAIN}`
  );

/** The word filter stopped it, and a moderator agreed. */
const keptHiddenMessage = ({ targetType, words }) =>
  around(
    `${THEIRS[targetType].replace("your", "Your")}`,
    words,
    ` wasn’t shared, because it has a word our rules don’t allow. ${ASK_AGAIN}`
  );

const putBackMessage = ({ targetType, words, neverShown }) =>
  around(
    `We looked again, and ${THEIRS[targetType]}`,
    words,
    neverShown ? " is shared now." : " is back up. Sorry about that."
  );

const restrictedMessage = ({ report }) =>
  `We’ve restricted your account for breaking ${rules(report)}, so you can’t post or comment. ${ASK_AGAIN}`;

const LIFTED_MESSAGE =
  "We looked again and lifted the restriction on your account. You can post and comment as before.";

/** `had` is what there was to take down: a name, a photo, or both. */
function identityMessage({ had, report }) {
  const both = had.name && had.photo;
  const what = both ? "name and photo" : had.photo ? "photo" : "name";
  return `We took down your ${what}. ${both ? "They" : "It"} broke ${rules(report)}. ${ASK_AGAIN}`;
}

/** What each kind is to the person who reported it. */
const REPORTED = Object.freeze({
  activity: "a post",
  comment: "a comment",
  space_post: "a post",
  space_post_comment: "a comment",
  segment: "a segment",
  user: "a profile",
});

const OUTCOMES = Object.freeze({
  "taken-down": "We looked at it and took it down.",
  acted: "We looked at it and acted on it.",
  gone: "We looked at it, and it isn’t up any more.",
  looked: "We looked at it.",
  fine: "We looked at it, and it doesn’t break our rules.",
  "fine-block":
    "We looked at it, and it doesn’t break our rules. You can block them if you’d rather not see them.",
});

const outcomeMessage = ({ targetType, outcome }) =>
  `Thanks for reporting ${REPORTED[targetType]}. ${OUTCOMES[outcome]}`;

/** One row for one thing, whichever report of it was decided. */
const rowId = ({ targetType, targetId }) =>
  `moderation-${createHash("sha256")
    .update(`${targetType}:${targetId}`)
    .digest("hex")
    .slice(0, 40)}`;
const rowRef = (firestore, uid, id) =>
  firestore.doc(`notifications/${uid}/items/${id}`);

const tell = ({
  firestore,
  uid,
  id,
  type = DECISION_TYPE,
  decision,
  message,
  isRepeat = (row) => row.decision === decision,
  serverTimestamp,
}) =>
  createNotification({
    firestore,
    fromUid: SENDER,
    toUid: uid,
    anonymous: true,
    notificationId: id,
    isRepeat,
    data: { type, decision, message },
    serverTimestamp,
  });

/** Whether something was done about a report, and not undone. */
const actedOn = (report) =>
  (report.hideAppliedByAdmin === true && !report.hideUndoneBy) ||
  (report.restrictAppliedByAdmin === true && !report.restrictionLiftedBy) ||
  !!report.identityRemovedBy;

/** Whether a report still says what it was filed for: it waits, or it was
 *  acted on lately. */
const stands = (report, now) =>
  report.status === "pending" ||
  (actedOn(report) &&
    millisOf(report.resolvedAt) > now - PUT_BACK_DAYS * 86_400_000);

/** Whether the person hears of a decision about what `record` is about:
 *  not when it, or their profile, was reported for an urgent reason. */
async function writerIsTold({ firestore, record, report, now = Date.now() }) {
  if (record.kept || record.childSafety || isUrgentReport(report)) return false;
  const { targetType, targetId, targetUid } = record;
  const others = await firestore
    .collection("reports")
    .where("targetId", "in", [...new Set([targetId, targetUid])])
    .get();
  return !others.docs
    .map((doc) => doc.data() || {})
    .some(
      (other) =>
        (other.targetType === "user" || other.targetType === targetType) &&
        isUrgentReport(other) &&
        stands(other, now)
    );
}

/** Whether they hear of the next decision about something out of sight, as
 *  moderationHold.listHeld lists it: Keep hidden on what the filter holds,
 *  or Put back, which only someone told it was taken down is told of. */
async function heldIsTold({ firestore, row }) {
  if (row.kept) return false;
  if (row.by === "filter")
    return writerIsTold({ firestore, record: row, report: {} });
  return (await rowRef(firestore, row.targetUid, rowId(row)).get()).exists;
}

const restrictionIsTold = async ({ firestore, uid }) =>
  (await rowRef(firestore, uid, RESTRICTION_ROW).get()).exists;

/** The words a row is known by, from the document or the report's copy. */
async function wordsOf({ firestore, record }) {
  let data = record.takenDown?.doc || record.reported;
  if (!data) {
    const live = await firestore.doc(targetPath(record)).get();
    data = (live.exists && live.data()) || {};
  }
  return ["text", "title", "body", "caption", "name", "runName", "workoutName"]
    .map((field) => data[field])
    .find((value) => typeof value === "string" && value.trim() !== "");
}

/** Whether the thing is out of sight now, through anyone's report of it. */
async function isDown({ firestore, record }) {
  const { targetType, targetId } = record;
  if (targetType === "activity") {
    const post = await firestore.doc(targetPath(record)).get();
    return post.exists && (post.data() || {}).flagged === true;
  }
  const { held } = await holdOn({
    firestore,
    tx: { get: (query) => query.get() },
    targetType,
    targetId,
  });
  return !!held;
}

/** Say what the decision on this record is now, once. */
async function tellWriter({ firestore, record, report, serverTimestamp }) {
  const { targetType, targetUid, takenDown, putBack } = record;
  const say = (id, decision, message) =>
    tell({ firestore, uid: targetUid, id, decision, message, serverTimestamp });
  const restricted =
    report.restrictAppliedByAdmin === true &&
    (await firestore.doc(`globalRestrictedUids/${targetUid}`).get()).exists;
  const id = rowId(record);

  if (takenDown?.by === "admin" || restricted) {
    if (!(await writerIsTold({ firestore, record, report }))) return;
    if (takenDown?.by === "admin") {
      const words = await wordsOf({ firestore, record });
      await say(
        id,
        "down",
        takenDown.neverShown
          ? keptHiddenMessage({ targetType, words })
          : takenDownMessage({ targetType, words, report })
      );
    }
    if (restricted)
      await say(RESTRICTION_ROW, "restricted", restrictedMessage({ report }));
    return;
  }

  if (!putBack || !(await rowRef(firestore, targetUid, id).get()).exists)
    return;
  // Down again since, through another report of it.
  if (await isDown({ firestore, record })) return;
  const words = await wordsOf({ firestore, record });
  await say(
    id,
    "back",
    putBackMessage({ targetType, words, neverShown: putBack.neverShown })
  );
}

/** What became of a settled report, as OUTCOMES says it: what was done about
 *  the same thing through anyone's report of it, while this one waited. */
async function outcomeOf({ firestore, record, report }) {
  const { targetType, targetId, targetUid } = record;
  const read = (path) => firestore.doc(path).get();
  const [all, hidden, live, blocked] = await Promise.all([
    firestore.collection("reports").where("targetId", "==", targetId).get(),
    isDown({ firestore, record }),
    targetType === "user" ? null : read(targetPath(record)),
    read(`blocks/${report.reporterId}/users/${targetUid}`),
  ]);
  const since = millisOf(report.createdAt) || 0;
  const done = all.docs
    .map((doc) => doc.data() || {})
    .filter(
      (other) =>
        other.targetType === targetType &&
        actedOn(other) &&
        Math.max(
          ...[other.identityRemovedAt, other.resolvedAt].map(
            (at) => millisOf(at) || 0
          )
        ) >= since
    );
  const down =
    hidden || done.some((other) => other.hideAppliedByAdmin === true);

  if (isUrgentReport(report))
    return down || done.length > 0 ? "acted" : "looked";
  if (down) return "taken-down";
  if (done.length > 0) return "acted";
  if (live && !live.exists) return "gone";
  // Who made a segment is not told to whoever reports it.
  return targetType === "segment" || blocked.exists ? "fine" : "fine-block";
}

/** Tell whoever filed this report that it is settled, once however many
 *  reports of the same thing they filed. */
async function tellReporter({ firestore, record, report, serverTimestamp }) {
  const { reporterId } = report;
  const { targetType, targetUid, putBack } = record;
  if (report.status !== "resolved" || !isDocumentId(reporterId)) return;
  if (reporterId === targetUid) return;
  const outcome = await outcomeOf({ firestore, record, report });
  const filed = millisOf(report.createdAt) || 0;
  await tell({
    firestore,
    uid: reporterId,
    id: rowId(record).replace("moderation-", "report-"),
    type: OUTCOME_TYPE,
    decision: outcome,
    message: outcomeMessage({ targetType, outcome }),
    // Told since they filed it. A put back is not told to them.
    isRepeat: (row) =>
      (row.decision === outcome || !!putBack) &&
      (millisOf(row.createdAt) || 0) >= filed,
    serverTimestamp,
  });
}

/** The restriction's row, once it is lifted: only for someone told of it. */
async function tellLifted({ firestore, uid, serverTimestamp }) {
  const [told, restricted] = await Promise.all([
    restrictionIsTold({ firestore, uid }),
    firestore.doc(`globalRestrictedUids/${uid}`).get(),
  ]);
  if (!told || restricted.exists) return;
  await tell({
    firestore,
    uid,
    id: RESTRICTION_ROW,
    decision: "lifted",
    message: LIFTED_MESSAGE,
    serverTimestamp,
  });
}

/** The record and the report behind what is done to a person themselves:
 *  the one a moderator came from, or the one that restricted them. */
async function causeOf({ firestore, uid, reportId }) {
  let id = reportId;
  if (!id) {
    const restriction = await firestore
      .doc(`globalRestrictedUids/${uid}`)
      .get();
    id = (restriction.exists && restriction.data().lastActionedReport) || null;
  }
  if (isDocumentId(id)) {
    const [record, report] = await Promise.all([
      firestore.doc(`reportAuthority/${id}`).get(),
      firestore.doc(`reports/${id}`).get(),
    ]);
    if (record.exists && report.exists && record.data().targetUid === uid)
      return { record: record.data(), report: report.data() };
  }
  return {
    record: { targetType: "user", targetId: uid, targetUid: uid },
    report: {},
  };
}

/** Whether they hear that their photo and name were taken down. */
const identityIsTold = async ({ firestore, uid, reportId }) =>
  writerIsTold({
    firestore,
    ...(await causeOf({ firestore, uid, reportId })),
  });

/** A removed name and photo, one row for each removal (`startedAt`). `had`
 *  is what there was to take down. */
async function tellIdentityRemoved({
  firestore,
  uid,
  reportId,
  startedAt,
  had,
  serverTimestamp,
}) {
  if (!had.name && !had.photo) return;
  const cause = await causeOf({ firestore, uid, reportId });
  if (!(await writerIsTold({ firestore, ...cause }))) return;
  await tell({
    firestore,
    uid,
    id: `moderation-profile-${millisOf(startedAt)}`,
    decision: "down",
    message: identityMessage({ had, report: cause.report }),
    serverTimestamp,
  });
}

module.exports = {
  DECISION_TYPE,
  MESSAGE_MAX,
  OUTCOME_TYPE,
  heldIsTold,
  identityIsTold,
  identityMessage,
  keptHiddenMessage,
  outcomeMessage,
  putBackMessage,
  restrictedMessage,
  restrictionIsTold,
  takenDownMessage,
  tellIdentityRemoved,
  tellLifted,
  tellReporter,
  tellWriter,
  writerIsTold,
};
