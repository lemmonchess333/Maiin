"use strict";
const { liftVolumeKgFor } = require("./lifetimeAccrual");
const { workoutChallengeIncrements } = require("./challengeBackfill");
const { markerDocId } = require("./challengeMarkers");
const { resolveTier } = require("./challengeTiers");
const {
  sourceActivityDateKey,
  challengeContainsActivityDate,
} = require("./challengeActivityWindow");
const { isTimedExerciseId } = require("./timedExerciseIds");
const { isBodyweightExerciseId } = require("./bodyweightExerciseIds");
const { FieldValue } = require("firebase-admin/firestore");

/** Mirror of src/lib/exerciseSummary.ts `formatExerciseSummary(..., "kg")` so a
 *  corrected workout's feed post formats bodyweight (`3 × 10 BW` / `3 × 10`) and
 *  weighted holds (`3 × 20 kg × 30 s`) identically to initial post creation. */
function formatCorrectedExerciseSummary(ex) {
  const sets = Math.max(0, Math.round(ex.sets?.length || 0));
  const reps = Math.max(0, Math.round(ex.sets?.[0]?.reps || 0));
  const weight = Math.max(0, Number(ex.sets?.[0]?.weightKg) || 0);
  if (sets === 0 && reps === 0) return "—";
  if (reps === 0) return `${sets} set${sets === 1 ? "" : "s"}`;
  const timed = ex.repUnit === "seconds" || isTimedExerciseId(ex.exerciseId);
  const done = `${reps}${timed ? " s" : ""}`;
  if (weight === 0) {
    if (timed) return `${sets} × ${done}`;
    return isBodyweightExerciseId(ex.exerciseId)
      ? `${sets} × ${done} BW`
      : `${sets} × ${done}`;
  }
  const weightStr = Number.isInteger(weight) ? String(weight) : weight.toFixed(1);
  return `${sets} × ${weightStr} kg × ${done}`;
}

/**
 * What a correction leaves of a post's moments (Soc15, src/lib/postMoments.ts).
 * A PR was judged against the lifter's records as the session finished,
 * and those live with the app, so a corrected session's post stops
 * claiming PRs rather than keep a claim the new sets may not hold. The
 * moments a correction cannot change stay: the streak a session reached,
 * a plan's week, a first session. The fields to update, empty for a post
 * that claims no PR.
 */
function correctedPostMoments(post) {
  const update = {};
  if (Array.isArray(post?.moments)) {
    const kept = post.moments.filter((moment) => moment?.kind !== "pr");
    if (kept.length !== post.moments.length)
      update.moments = kept.length > 0 ? kept : FieldValue.delete();
  }
  if (post && "prCount" in post) update.prCount = FieldValue.delete();
  return update;
}

/** Reconcile credited amounts against the current source. Marker deltas
 * make duplicate/out-of-order updates harmless. Missing markers can arise from zero-volume originals or a delayed create;
 * current source reads and the same eligibility predicates guard initial credit. */
async function reconcileWorkoutMetrics(db, uid, workoutId) {
  const sourceRef = db.doc(`users/${uid}/workouts/${workoutId}`);
  const totalsRef = db.doc(`users/${uid}/lifetime/totals`);
  const lifetimeMarker = db.doc(
    `users/${uid}/lifetime/applied_lift_${workoutId}`
  );
  await db.runTransaction(async (tx) => {
    const [source, totals, marker] = await Promise.all([
      tx.get(sourceRef),
      tx.get(totalsRef),
      tx.get(lifetimeMarker),
    ]);
    if (!source.exists || (marker.exists && !totals.exists)) return;
    const data = source.data();
    const applied = marker.exists
      ? (marker.data().appliedValue ?? data.sourceVolumeAtFirstCorrection)
      : 0;
    if (!Number.isFinite(applied)) return;
    const value = liftVolumeKgFor(data);
    if (value === applied) return;
    tx.set(
      totalsRef,
      {
        liftVolumeKg: Math.max(
          0,
          (Number(totals.data()?.liftVolumeKg) || 0) + value - applied
        ),
      },
      { merge: true }
    );
    tx.set(
      lifetimeMarker,
      {
        kind: "lift",
        sourceId: workoutId,
        appliedValue: value,
        appliedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
  // Feed summaries are server-owned. Read the current link and facts together
  // so a delayed correction cannot overwrite a newer summary or another author.
  await db.runTransaction(async (tx) => {
    const source = await tx.get(sourceRef);
    if (!source.exists || !source.data().sharedActivityId) return;
    const data = source.data();
    const activityRef = db.collection("activities").doc(data.sharedActivityId);
    const activity = await tx.get(activityRef);
    if (!activity.exists || activity.data().authorId !== uid) return;
    const exercises = (data.exercises || []).filter((ex) => ex.sets?.length);
    tx.update(activityRef, {
      totalVolume: liftVolumeKgFor(data),
      duration: (data.durationMinutes || 0) * 60,
      exerciseCount: exercises.length,
      exercises: exercises.map((ex) => ({
        name: ex.exerciseName,
        sets: ex.sets.length,
        reps: ex.sets[0].reps,
        weightKg: ex.sets[0].weightKg,
        setCount: ex.sets.length,
        targetReps: ex.sets[0].reps,
        targetWeightKg: ex.sets[0].weightKg,
        summary: formatCorrectedExerciseSummary(ex),
        ...(ex.exerciseId ? { exerciseId: ex.exerciseId } : {}),
        // The superset it was done in, as the app's post rows carry it.
        ...(typeof ex.superset === "number" ? { superset: ex.superset } : {}),
      })),
      ...correctedPostMoments(activity.data()),
    });
  });
  const challenges = await db.collection("challenges").get();
  for (const challenge of challenges.docs) {
    const participantRef = challenge.ref.collection("participants").doc(uid);
    await db.runTransaction(async (tx) => {
      const [source, participant] = await Promise.all([
        tx.get(sourceRef),
        tx.get(participantRef),
      ]);
      if (!source.exists || !participant.exists) return;
      const markerRef = participantRef
        .collection("applied")
        .doc(markerDocId(participant.data().joinedAt, workoutId, "unused"));
      const marker = await tx.get(markerRef);
      const applied = marker.data();
      const metric = applied?.metric ?? challenge.data().metric;
      const activityDateKey = sourceActivityDateKey(source.data());
      if (
        !marker.exists &&
        !challengeContainsActivityDate(challenge.data(), activityDateKey)
      )
        return;
      if (metric !== "total_volume" && metric !== "hybrid_score") return;
      const value =
        workoutChallengeIncrements(source.data()).find(
          (increment) => increment.metric === metric
        )?.value ?? 0;
      const previous = Number(applied?.incrementBy ?? 0);
      if (!Number.isFinite(previous) || previous === value) return;
      const currentValue = Math.max(
        0,
        (Number(participant.data().currentValue) || 0) + value - previous
      );
      tx.update(participantRef, {
        currentValue,
        tierAchieved: resolveTier(currentValue, challenge.data().tiers, metric),
      });
      tx.set(
        markerRef,
        {
          metric,
          incrementBy: value,
          activityDateKey,
          appliedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
  }
}
module.exports = {
  reconcileWorkoutMetrics,
  correctedPostMoments,
  formatCorrectedExerciseSummary,
};

