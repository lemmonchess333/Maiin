"use strict";

/**
 * Programme command transaction (packet 18).
 *
 * The authoritative read-modify-write for users/{uid}/programState/current,
 * extracted from the applyProgramCommand callable so it can be exercised
 * directly against the Firestore emulator (integration tests) as well as run in
 * production. Reads receipt + ProgramState + profile + deletion ledger +
 * tombstone BEFORE any write, applies exactly one validated command via the
 * pure reducer, and atomically writes sanitized state + the optional
 * deterministic workout doc + the idempotency receipt.
 *
 * NOT a client mirror — this is server-only orchestration (it uses HttpsError +
 * admin Timestamp). Callers pass an already-validated command
 * (programCommands.assertClientProgramCommand) and a single `now`.
 */

const functions = require("firebase-functions/v1");
const admin = require("./adminSdk");
const programCommands = require("./programCommands");
const accountDeletionStatus = require("./accountDeletionStatus");
const accountDeletionLocks = require("./accountDeletionLocks");
const deletedAccountsTombstone = require("./deletedAccountsTombstone");
const accountDeletionLedger = require("./accountDeletionLedger");
const { runMoveEvidenceWindow, runMoveCompletionEvidence, runMoveSavedEvidenceRow } = require("./runReschedule");
const {
  sanitizeProgramState,
  programStateTooLarge,
} = require("./programStateSanitizer");

/**
 * The ONLY profile fields a command reducer may write. Deliberately tiny: the
 * programme boundary owns programState, and reaching into the user document
 * at all is an exception made for two invariants: runMode must agree with
 * runPlan.phase (skipRecoveryEarly), and a block's focus kept at its end is
 * the person's standing focus (endTrainingBlockKeepingFocus, H22), which a
 * Lift plan save builds from. Anything outside this list is dropped and
 * logged rather than written.
 */
const PROFILE_EFFECT_KEYS = ["runMode", "raceGoal", "primaryGoal"];

/**
 * @param {object} args
 * @param {FirebaseFirestore.Firestore} args.firestore
 * @param {string} args.uid
 * @param {object} args.command - already validated by assertClientProgramCommand
 * @param {number} args.now - single timestamp reused across contention retries
 * @returns {Promise<{ duplicate: boolean, committedUpdatedAt: number|null }>}
 */
async function runProgramCommandTransaction({ firestore, uid, command, now }) {
  const programRef = firestore
    .collection("users")
    .doc(uid)
    .collection("programState")
    .doc("current");
  const receiptRef = programRef
    .collection("commandReceipts")
    .doc(command.commandId);

  let duplicate = false;
  let committedUpdatedAt = null;

  await firestore.runTransaction(async (tx) => {
    const deletionRef = firestore
      .collection(accountDeletionLedger.COLLECTION)
      .doc(uid);
    const tombstoneRef = firestore
      .collection(deletedAccountsTombstone.COLLECTION)
      .doc(uid);
    const profileRef = firestore.collection("users").doc(uid);
    const [receiptSnap, programSnap, profileSnap, deletionSnap, tombstoneSnap] =
      await Promise.all([
        tx.get(receiptRef),
        tx.get(programRef),
        tx.get(profileRef),
        tx.get(deletionRef),
        tx.get(tombstoneRef),
      ]);

    // Idempotency: a completed command's receipt short-circuits.
    if (receiptSnap.exists) {
      duplicate = true;
      return;
    }
    // In-transaction deletion gate (closes the entry-to-commit race the
    // callable-entry lock can't).
    if (
      deletionSnap.exists &&
      accountDeletionStatus.isStatusActive(deletionSnap.get("status"))
    ) {
      throw accountDeletionLocks.wrapAsHttpsError(
        accountDeletionStatus.makeAccountDeletingError(uid)
      );
    }
    if (
      tombstoneSnap.exists &&
      accountDeletionStatus.isTombstoneLive(tombstoneSnap.data(), now)
    ) {
      throw accountDeletionLocks.wrapAsHttpsError(
        accountDeletionStatus.makeAccountDeletedError(uid)
      );
    }
    if (!programSnap.exists) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Your programme is not ready. Refresh and try again."
      );
    }

    const result = programCommands.applyProgramCommand({
      state: programSnap.data(),
      profile: profileSnap.data() || {},
      command,
      now,
    });

    // Soft completion is derived by the client's catalogue-aware claim map,
    // not persisted on the planned slot. Guard the entire evidence the person
    // reviewed instead of introducing a second claim engine or permanently
    // blocking an unrelated saved run. Query reads participate in transaction
    // conflict detection; a newly saved/corrected run invalidates the preview.
    if (command.kind === "moveRunDay" && command.expected) {
      const currentDays = programSnap.data().runDays || [];
      const window = runMoveEvidenceWindow(currentDays);
      if (!window) {
        throw new functions.https.HttpsError("failed-precondition", "Your plan changed. Review the latest week.");
      }
      const runs = profileRef.collection("runs");
      const lower = Date.parse(window.since) - 14 * 60 * 60 * 1000;
      const upper = Date.parse(window.until) + 38 * 60 * 60 * 1000;
      const [dated, timed] = await Promise.all([
        tx.get(runs.where("date", ">=", window.since).where("date", "<=", window.until).limit(257)),
        tx.get(runs.where("completedAt", ">=", admin.firestore.Timestamp.fromMillis(lower))
          .where("completedAt", "<=", admin.firestore.Timestamp.fromMillis(upper)).limit(257)),
      ]);
      if (dated.size > 256 || timed.size > 256) {
        throw new functions.https.HttpsError("failed-precondition", "Too many saved activities to review this change. Refresh your plan.");
      }
      const unique = new Map([...dated.docs, ...timed.docs].map(doc => [doc.id, doc]));
      const timezone = profileSnap.data()?.timezone;
      const rows = [...unique.values()].flatMap(doc => {
        const row = runMoveSavedEvidenceRow(doc.id, doc.data(), instant => programCommands.localDateInZone(instant, timezone));
        return row ? [row] : [];
      });
      if (runMoveCompletionEvidence(currentDays, rows) !== command.expected.completionEvidence) {
        throw new functions.https.HttpsError("failed-precondition", "Your saved activities changed. Review the latest week.");
      }
    }

    const sanitized = sanitizeProgramState(result.state);
    if (sanitized.dropped.length > 0 || programStateTooLarge(sanitized.value)) {
      functions.logger.warn("applyProgramCommand.invalid_state", {
        uid,
        kind: command.kind,
        dropped: sanitized.dropped,
      });
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Programme command produced invalid state."
      );
    }

    tx.set(programRef, sanitized.value);
    // completeWorkoutDay's effect: the deterministic programme workout doc. The
    // reducer omits createdAt (it is pure) — inject the admin Timestamp here so
    // both docs commit atomically.
    if (result.effects.workout) {
      const workoutRef = profileRef
        .collection("workouts")
        .doc("programme-" + command.completion.completionId);
      tx.set(workoutRef, {
        ...result.effects.workout,
        createdAt: admin.firestore.Timestamp.now(),
      });
    }
    // skipRecoveryEarly's effect: the run-mode materialization patch, and
    // endTrainingBlockKeepingFocus's: the kept focus (H22). Written
    // in the SAME transaction as the programState change, which is the whole
    // reason that writer moved here — as two separate client writes, either
    // could land alone and leave profile.runMode disagreeing with
    // runPlan.phase.
    //
    // NOT routed through sanitizeProfileData, deliberately and for the same
    // reason dailyRaceReconciliationSweep isn't: that sanitizer DROPS
    // `raceGoal: null` (its cleanObject returns undefined for null), so the
    // clear — the entire point of the freeform exit — would silently not
    // happen. Safe because this patch is server-derived: it comes from
    // `resolveRecoveryExit` over transaction-current state, and the command
    // carries no profile payload at all. The key allow-list below keeps that
    // true if a future reducer emits a wider effect.
    if (result.effects.profile) {
      const patch = {};
      for (const key of PROFILE_EFFECT_KEYS) {
        if (key in result.effects.profile) {
          patch[key] = result.effects.profile[key];
        }
      }
      const unexpected = Object.keys(result.effects.profile).filter(
        (k) => !PROFILE_EFFECT_KEYS.includes(k)
      );
      if (unexpected.length > 0) {
        functions.logger.warn("applyProgramCommand.profile_effect_dropped", {
          uid,
          kind: command.kind,
          dropped: unexpected,
        });
      }
      if (Object.keys(patch).length > 0) {
        tx.set(profileRef, patch, { merge: true });
      }
    }
    tx.create(receiptRef, programCommands.makeCommandReceipt({ command, now }));
    committedUpdatedAt = now;
  });

  return { duplicate, committedUpdatedAt };
}

module.exports = { runProgramCommandTransaction, PROFILE_EFFECT_KEYS };
