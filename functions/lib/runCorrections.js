"use strict";
/**
 * A saved run whose track changed has what the server credited from it
 * made to match it: its lifetime distance, its challenge progress, its
 * community-goal credit and its post's figures. Its segment efforts are
 * matched again by onRunUpdated through lib/segments.
 *
 * The track changes when the runner crops the run on its page (
 * RunCropSheet), which rewrote its distance, time and best efforts while
 * onRunUpdated reconciled only what reads the session's day (participation
 * goals, leagues, Space weeks): every credit read from the distance kept
 * the run uncropped (the 28 November audit). It is the run's twin of
 * lib/workoutCorrections, and reads the same way.
 *
 * Read from the current documents, never the event's snapshot, so a late,
 * repeated or out-of-order delivery writes the newest figures once. Each
 * credit's marker records what it applied, so the correction moves it by
 * the difference: a challenge that has ended is corrected as a delete
 * would correct it, without crediting the run afresh. A run with no
 * marker yet (its create has not run, or it never counted) is credited as
 * a new one is, and the create then finds the marker and adds nothing.
 */
const admin = require("./adminSdk");
const { runMetersFor } = require("./lifetimeAccrual");
const { runChallengeIncrements } = require("./challengeBackfill");
const { markerDocId } = require("./challengeMarkers");
const { resolveTier } = require("./challengeTiers");
const {
  sourceActivityDateKey,
  challengeContainsActivityDate,
} = require("./challengeActivityWindow");
const {
  isVolumeEligibleRun,
  isSharedEligibleRun,
} = require("./runEligibility");
const fastestEffortRebuild = require("./fastestEffortRebuild");

const finiteOrNull = (value) => {
  const n = Number(value);
  return value != null && Number.isFinite(n) ? n : null;
};

/** The saved trace as far as a change to it shows: its length and ends. */
function traceKey(points) {
  if (!Array.isArray(points) || points.length === 0) return "none";
  const first = points[0] || {};
  const last = points[points.length - 1] || {};
  return `${points.length}:${first.timestamp}:${last.timestamp}`;
}

/** True when an update changed what the run's credits are read from: its
 *  distance, time, best efforts, trace or whether it counts. */
function runTrackMayHaveChanged(before = {}, after = {}) {
  const b = before || {};
  const a = after || {};
  return (
    finiteOrNull(b.distance) !== finiteOrNull(a.distance) ||
    finiteOrNull(b.duration) !== finiteOrNull(a.duration) ||
    JSON.stringify(b.bestEfforts ?? null) !==
      JSON.stringify(a.bestEfforts ?? null) ||
    traceKey(b.points) !== traceKey(a.points) ||
    isVolumeEligibleRun(b) !== isVolumeEligibleRun(a) ||
    isSharedEligibleRun(b) !== isSharedEligibleRun(a)
  );
}

/** Metres the run adds to the lifetime total: none unless it counts, as
 *  onRunCreated credits it. */
function lifetimeMetres(data) {
  return isVolumeEligibleRun(data || {}) ? runMetersFor(data) : 0;
}

const runRef = (db, uid, runId) =>
  db.collection("users").doc(uid).collection("runs").doc(runId);

function serverTimestamp(fieldValue) {
  return (fieldValue || admin.firestore.FieldValue).serverTimestamp();
}

/**
 * The lifetime distance moved by the difference between what the run
 * credited and what it counts now. `fallbackApplied` is the figure a
 * marker written before markers kept theirs (`appliedValue`) applied:
 * the run's distance before this update.
 */
async function reconcileRunLifetimeDistance(
  db,
  uid,
  runId,
  { fallbackApplied = 0, fieldValue } = {}
) {
  const sourceRef = runRef(db, uid, runId);
  const totalsRef = db.doc(`users/${uid}/lifetime/totals`);
  const markerRef = db.doc(`users/${uid}/lifetime/applied_run_${runId}`);
  return db.runTransaction(async (tx) => {
    const [source, totals, marker] = await Promise.all([
      tx.get(sourceRef),
      tx.get(totalsRef),
      tx.get(markerRef),
    ]);
    // A marker with no totals is an account being swept: write nothing.
    if (!source.exists || (marker.exists && !totals.exists)) return false;
    const value = lifetimeMetres(source.data());
    const applied = marker.exists
      ? Number(marker.data().appliedValue ?? fallbackApplied)
      : 0;
    if (!Number.isFinite(applied) || value === applied) return false;
    if (!marker.exists && !(value > 0)) return false;
    const current = Number((totals.exists && totals.data().runMeters) || 0);
    tx.set(
      totalsRef,
      { runMeters: Math.max(0, current + value - applied) },
      { merge: true }
    );
    tx.set(
      markerRef,
      {
        kind: "run",
        sourceId: runId,
        appliedValue: value,
        appliedAt: serverTimestamp(fieldValue),
      },
      { merge: true }
    );
    return true;
  });
}

/**
 * The run's progress in every challenge it is credited in, or should be:
 * a distance (total_km, hybrid_score) moves by the difference; a fastest
 * effort the run held is rebuilt from the runs that exist now, the
 * cropped one among them, and the run is applied again if it still
 * reaches the distance. `applyFastestEffort` is index.js's
 * applyFastestEffortToChallenge, the one apply path for a fastest effort.
 */
async function reconcileRunChallenges(
  db,
  uid,
  runId,
  { applyFastestEffort, fieldValue } = {}
) {
  const sourceRef = runRef(db, uid, runId);
  const source = await sourceRef.get();
  if (!source.exists) return;
  const data = source.data() || {};
  // What a challenge takes from a run is what other people see of it, so
  // a run added from Apple Health that no device recorded adds nothing
  // (Run31), here as when it was created.
  const increments = isSharedEligibleRun(data)
    ? runChallengeIncrements(data)
    : [];
  const activityDateKey = sourceActivityDateKey(data);
  const challenges = await db.collection("challenges").get();
  const failed = [];
  for (const challenge of challenges.docs) {
    try {
      await reconcileInOne(db, challenge, uid, runId, {
        sourceRef,
        increments,
        activityDateKey,
        applyFastestEffort,
        fieldValue,
      });
    } catch (err) {
      failed.push(challenge.id);
      console.error(
        `reconcileRunChallenges: error for ${uid}/${runId} in ${challenge.id}:`,
        err.message
      );
    }
  }
  if (failed.length > 0) {
    throw new Error(
      `reconcileRunChallenges: ${failed.length} challenge(s) not corrected for ${uid}/${runId}: ${failed.join(", ")}`
    );
  }
}

async function reconcileInOne(
  db,
  challengeDoc,
  uid,
  runId,
  { sourceRef, increments, activityDateKey, applyFastestEffort, fieldValue }
) {
  const challenge = challengeDoc.data() || {};
  const metric = challenge.metric;
  const sum = metric === "total_km" || metric === "hybrid_score";
  if (!sum && metric !== "fastest_effort") return;
  const participantRef = challengeDoc.ref.collection("participants").doc(uid);
  const probe = await participantRef.get();
  if (!probe.exists) return;
  const markerOf = (participant) =>
    participantRef
      .collection("applied")
      .doc(markerDocId(participant.data().joinedAt, runId, "unused"));

  if (sum) {
    const value =
      increments.find((increment) => increment.metric === metric)?.value ?? 0;
    await db.runTransaction(async (tx) => {
      const participant = await tx.get(participantRef);
      if (!participant.exists) return;
      const markerRef = markerOf(participant);
      const marker = await tx.get(markerRef);
      if (
        !marker.exists &&
        !challengeContainsActivityDate(challenge, activityDateKey)
      )
        return;
      if (!marker.exists && !(value > 0)) return;
      const previous = Number(marker.exists ? marker.data().incrementBy : 0);
      if (!Number.isFinite(previous) || previous === value) return;
      // To the hundredth, as the increments are, so 12 - 12 + 5.2 reads 5.2.
      const currentValue =
        Math.round(
          Math.max(
            0,
            (Number(participant.data().currentValue) || 0) + value - previous
          ) * 100
        ) / 100;
      tx.update(participantRef, {
        currentValue,
        tierAchieved: resolveTier(currentValue, challenge.tiers || {}, metric),
      });
      tx.set(
        markerRef,
        {
          metric,
          incrementBy: value,
          activityDateKey,
          appliedAt: serverTimestamp(fieldValue),
        },
        { merge: true }
      );
    });
    return;
  }

  const effort = increments.find(
    (increment) => increment.metric === "fastest_effort"
  );
  const target = Number(challenge.targetDistance) || 0;
  const reaches = Boolean(effort) && target > 0 && effort.meters >= target;
  const runSeconds = reaches ? Math.round(effort.seconds) : null;
  const next = await db.runTransaction(async (tx) => {
    const participant = await tx.get(participantRef);
    if (!participant.exists) return "none";
    const markerRef = markerOf(participant);
    const marker = await tx.get(markerRef);
    if (!marker.exists) return reaches ? "apply" : "none";
    if (reaches && Number(marker.data().runSeconds) === runSeconds)
      return "none";
    // The best it set can't be taken back from the marker, which keeps
    // the run's own time: rebuilt from the runs below, as a delete does.
    tx.delete(markerRef);
    return "rebuild";
  });
  if (next === "rebuild")
    await fastestEffortRebuild.rebuildFastestEffortInChallenge(
      db,
      challengeDoc.id,
      challenge,
      uid
    );
  if ((next === "rebuild" || next === "apply") && reaches && applyFastestEffort)
    await applyFastestEffort(
      challengeDoc.id,
      challenge,
      uid,
      effort.meters,
      effort.seconds,
      runId,
      activityDateKey,
      sourceRef
    );
}

/** True when the stored GPS trace itself changed (eg. RunCropSheet). */
function runRoutePointsChanged(before = {}, after = {}) {
  return traceKey((before || {}).points) !== traceKey((after || {}).points);
}

const EARTH_RADIUS_M = 6371000;
const DEFAULT_ZONE_RADIUS_M = 500;
const DEFAULT_CLIP_METERS = 200;
const MAX_CLIP_FRACTION_PER_END = 0.1;
const ROUTE_PREVIEW_BUDGET = 20;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isCoord(value, bound) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= bound
  );
}

function normalizeTrace(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let gap = false;
  for (const p of raw) {
    if (!p || typeof p !== "object" || !isCoord(p.lat, 90) || !isCoord(p.lon, 180)) {
      gap = true;
      continue;
    }
    out.push({
      lat: p.lat,
      lon: p.lon,
      ...(out.length > 0 && (gap || p.breakBefore === true)
        ? { breakBefore: true }
        : {}),
    });
    gap = false;
  }
  return out;
}

function normalizeZones(raw) {
  if (!Array.isArray(raw)) return null;
  const zones = [];
  for (const z of raw) {
    if (!z || !isCoord(z.lat, 90) || !isCoord(z.lon, 180)) return null;
    const radius =
      typeof z.radiusMeters === "number" &&
      Number.isFinite(z.radiusMeters) &&
      z.radiusMeters > 0
        ? z.radiusMeters
        : DEFAULT_ZONE_RADIUS_M;
    zones.push({ lat: z.lat, lon: z.lon, radiusMeters: radius });
  }
  return zones;
}

function crossesPrivacyZone(a, b, zones) {
  return zones.some((zone) => {
    const scale = Math.cos(toRad(zone.lat));
    const ax = (a.lon - zone.lon) * scale;
    const ay = a.lat - zone.lat;
    const bx = (b.lon - zone.lon) * scale;
    const by = b.lat - zone.lat;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    const metres = toRad(Math.hypot(ax + t * dx, ay + t * dy)) * EARTH_RADIUS_M;
    return metres <= zone.radiusMeters * 1.01;
  });
}

function cutZonesFromTrace(points, zones) {
  if (!zones || zones.length === 0 || points.length === 0) return points;
  const inside = points.map((p) =>
    zones.some(
      (z) => haversineMeters(p.lat, p.lon, z.lat, z.lon) <= z.radiusMeters
    )
  );
  const breaks = points.map(
    (p, idx) =>
      idx > 0 &&
      !p.breakBefore &&
      !inside[idx - 1] &&
      !inside[idx] &&
      crossesPrivacyZone(points[idx - 1], p, zones)
  );
  if (!inside.some(Boolean) && !breaks.some(Boolean)) return points;

  const drop = new Array(points.length).fill(false);
  const margin = Math.ceil(points.length * 0.05);
  let i = 0;
  while (i < points.length) {
    if (!inside[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < points.length && inside[j]) j++;
    for (
      let k = Math.max(0, i - margin);
      k < Math.min(points.length, j + margin);
      k++
    ) {
      drop[k] = true;
    }
    i = j;
  }

  const safe = [];
  let cut = false;
  for (let idx = 0; idx < points.length; idx++) {
    if (drop[idx]) {
      cut = true;
      continue;
    }
    const point = points[idx];
    safe.push(
      (cut || breaks[idx]) && safe.length > 0
        ? { lat: point.lat, lon: point.lon, breakBefore: true }
        : point
    );
    cut = false;
  }
  return safe;
}

function clipEnds(points, trimMeters = DEFAULT_CLIP_METERS) {
  if (points.length < 3 || trimMeters <= 0) return points.slice();
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
  }
  const effectiveTrim = Math.min(trimMeters, total * MAX_CLIP_FRACTION_PER_END);
  if (effectiveTrim <= 0) return points.slice();

  let acc = 0;
  let startIdx = 0;
  for (let i = 1; i < points.length; i++) {
    acc += haversineMeters(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
    if (acc >= effectiveTrim) {
      startIdx = i;
      break;
    }
  }

  let accEnd = 0;
  let endIdx = points.length - 1;
  for (let i = points.length - 1; i > 0; i--) {
    accEnd += haversineMeters(
      points[i].lat,
      points[i].lon,
      points[i - 1].lat,
      points[i - 1].lon
    );
    if (accEnd >= effectiveTrim) {
      endIdx = i - 1;
      break;
    }
  }
  if (endIdx - startIdx < 1) return points.slice();
  return points.slice(startIdx, endIdx + 1);
}

function sampleSharedPreview(points, budget = ROUTE_PREVIEW_BUDGET) {
  if (points.length <= budget) {
    return points.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      ...(p.breakBefore ? { breakBefore: true } : {}),
    }));
  }
  const segments = [];
  for (const point of points) {
    if (segments.length === 0 || point.breakBefore) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  const kept = segments
    .filter((s) => s.length > 1)
    .slice(0, Math.floor(budget / 2));
  let remaining = budget;
  return kept.flatMap((segment, index) => {
    const reserved = (kept.length - index - 1) * 2;
    const count = Math.min(segment.length, remaining - reserved);
    remaining -= count;
    const step = (segment.length - 1) / (count - 1);
    return Array.from({ length: count }, (_, i) => {
      const p = segment[Math.round(i * step)];
      return {
        lat: p.lat,
        lon: p.lon,
        ...(i === 0 && p.breakBefore ? { breakBefore: true } : {}),
      };
    });
  });
}

function buildCroppedRoutePreview(rawPoints, zones, showEnds) {
  if (zones === null) return [];
  const trace = normalizeTrace(rawPoints);
  const zoned = cutZonesFromTrace(trace, zones);
  const shared = showEnds ? zoned : clipEnds(zoned);
  return sampleSharedPreview(shared, ROUTE_PREVIEW_BUDGET);
}

async function readAuthorRoutePrivacy(db, uid) {
  try {
    const userRef = db.collection("users").doc(uid);
    const [userSnap, zonesSnap] = await Promise.all([
      userRef.get(),
      userRef.collection("privacyZones").get(),
    ]);
    const account = (userSnap.exists && userSnap.data()) || {};
    const zones = normalizeZones(zonesSnap.docs.map((d) => d.data() || {}));
    return {
      zones,
      showEnds: account.hideSharedRouteEnds === false,
    };
  } catch {
    return { zones: null, showEnds: false };
  }
}

/** The moments a post claims from the run's track, which a changed track
 *  may no longer hold: its longest run, a first distance, a fastest
 *  effort (src/lib/postMoments.ts). The others stay. */
const TRACK_MOMENTS = new Set(["longestRun", "firstDistance", "fastestEffort"]);

/**
 * The run's post takes its figures: distance, time, pace, climb and
 * calories. When the GPS trace itself was cropped (`trackChanged`), a post
 * that shared a route also has its `routePreview` re-cut against the
 * author's privacy zones and end-clip setting, and any stale uncropped
 * `routeMap` image is removed from both the post and Storage so trimmed
 * endpoints never stay live on the feed. A post whose route was withheld
 * stays withheld.
 */
async function syncSharedRunFigures(
  db,
  uid,
  runId,
  { fieldValue, trackChanged = false, getBucket, logger } = {}
) {
  const FieldValue = fieldValue || admin.firestore.FieldValue;
  const sourceRef = runRef(db, uid, runId);
  const privacy = trackChanged ? await readAuthorRoutePrivacy(db, uid) : null;
  let cleanupMapTarget = null;

  const outcome = await db.runTransaction(async (tx) => {
    const run = await tx.get(sourceRef);
    if (!run.exists) return "unchanged";
    const data = run.data() || {};
    const activityId = data.sharedActivityId;
    if (typeof activityId !== "string" || !activityId) return "unchanged";
    const activityRef = db.collection("activities").doc(activityId);
    const activity = await tx.get(activityRef);
    if (!activity.exists) return "unchanged";
    const post = activity.data() || {};
    if (post.authorId !== uid || post.type !== "run") return "unchanged";
    const update = {};
    for (const field of [
      "distance",
      "duration",
      "avgPace",
      "elevationGain",
      "calories",
    ]) {
      const value = finiteOrNull(data[field]);
      if (value !== null && finiteOrNull(post[field]) !== value)
        update[field] = value;
    }

    if (trackChanged) {
      const sharedOriginally =
        Array.isArray(post.routePreview) && post.routePreview.length > 1;
      if (sharedOriginally && privacy) {
        const nextPreview = buildCroppedRoutePreview(
          data.points,
          privacy.zones,
          privacy.showEnds
        );
        if (JSON.stringify(post.routePreview) !== JSON.stringify(nextPreview)) {
          update.routePreview = nextPreview;
        }
      }
      if (post.routeMap !== undefined) {
        update.routeMap = FieldValue.delete();
        cleanupMapTarget = { data: post, activityId };
      } else if (sharedOriginally) {
        cleanupMapTarget = { data: post, activityId };
      }
    }

    if (Object.keys(update).length === 0) return "unchanged";
    if (Array.isArray(post.moments)) {
      const kept = post.moments.filter(
        (moment) => !TRACK_MOMENTS.has(moment && moment.kind)
      );
      if (kept.length !== post.moments.length)
        update.moments = kept.length > 0 ? kept : FieldValue.delete();
    }
    tx.update(activityRef, update);
    return "updated";
  });

  if (cleanupMapTarget && typeof getBucket === "function") {
    const { deleteRouteMapFiles } = require("./routeMapFiles");
    await deleteRouteMapFiles({
      data: cleanupMapTarget.data,
      activityId: cleanupMapTarget.activityId,
      getBucket,
      logger,
    });
  }
  return outcome;
}

/**
 * Re-cuts `routePreview` (and removes any stale static `routeMap` image) across
 * the runner's shared run posts when a privacy zone is added, moved or deleted
 * (`onPrivacyZoneWritten`). Posts whose route was withheld (`routePreview`
 * absent or empty) stay withheld.
 */
async function refreshSharedRunRoutesForPrivacy(
  db,
  uid,
  { fieldValue, getBucket, logger } = {}
) {
  const FieldValue = fieldValue || admin.firestore.FieldValue;
  const privacy = await readAuthorRoutePrivacy(db, uid);
  if (!privacy || privacy.zones === null) return 0;

  const runsSnap = await db
    .collection("users")
    .doc(uid)
    .collection("runs")
    .get();
  let updatedCount = 0;
  const cleanupTargets = [];

  for (const runDoc of runsSnap.docs) {
    const initial = runDoc.data() || {};
    if (
      typeof initial.sharedActivityId !== "string" ||
      !initial.sharedActivityId
    ) {
      continue;
    }
    const sourceRef = runRef(db, uid, runDoc.id);
    await db.runTransaction(async (tx) => {
      const run = await tx.get(sourceRef);
      if (!run.exists) return;
      const data = run.data() || {};
      const activityId = data.sharedActivityId;
      if (typeof activityId !== "string" || !activityId) return;
      const activityRef = db.collection("activities").doc(activityId);
      const activity = await tx.get(activityRef);
      if (!activity.exists) return;
      const post = activity.data() || {};
      if (post.authorId !== uid || post.type !== "run") return;
      if (!Array.isArray(post.routePreview) || post.routePreview.length <= 1) {
        return;
      }

      const nextPreview = buildCroppedRoutePreview(
        data.points,
        privacy.zones,
        privacy.showEnds
      );
      if (JSON.stringify(post.routePreview) === JSON.stringify(nextPreview)) {
        return;
      }

      const update = { routePreview: nextPreview };
      if (post.routeMap !== undefined) {
        update.routeMap = FieldValue.delete();
      }
      cleanupTargets.push({ data: post, activityId });
      tx.update(activityRef, update);
      updatedCount += 1;
    });
  }

  if (cleanupTargets.length > 0 && typeof getBucket === "function") {
    const { deleteRouteMapFiles } = require("./routeMapFiles");
    for (const target of cleanupTargets) {
      await deleteRouteMapFiles({
        data: target.data,
        activityId: target.activityId,
        getBucket,
        logger,
      });
    }
  }
  return updatedCount;
}

module.exports = {
  runTrackMayHaveChanged,
  runRoutePointsChanged,
  buildCroppedRoutePreview,
  reconcileRunLifetimeDistance,
  reconcileRunChallenges,
  syncSharedRunFigures,
  refreshSharedRunRoutesForPrivacy,
  lifetimeMetres,
};

