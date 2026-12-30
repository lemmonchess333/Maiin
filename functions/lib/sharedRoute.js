"use strict";

/**
 * What a route other people can see may hold, by its author's privacy
 * settings as they are now.
 *
 * The phone cuts a route before it posts it, with the zones it knew at the
 * tap. The post can land long after: it waits in the phone's queue until
 * there is a signal, and a zone can be added from another phone, or while
 * the post is on its way. So the server cuts it again, against the zones in
 * the database, at each point other people could start to see it: a feed
 * post as it is given its audience (lib/heldPosts.js), a Space post as it is
 * written (lib/spacePostPublish.js), a map image as it is kept
 * (lib/photoUpload.js). The settings are read in the transaction that
 * publishes. A zone added in the meantime either is in that read or lands
 * after the post does, and then its own trigger finds the post
 * (lib/sharedRoutePosts.js).
 *
 * The three rules:
 *   - A shared route only ever loses points. It is cut from the
 *     coordinates it holds, never built again from the run, so deleting a
 *     zone, or showing route ends again, puts nothing back on a post that
 *     went out without it.
 *   - Settings that cannot be read, or a zone that makes no sense, share no
 *     route. A read that fails throws, and what was being published waits.
 *   - The run is not touched. Its owner's own map and files keep what they
 *     had; only the copies made for other people are cut.
 *
 * `routeEnds` on a post says whether its start and finish are off
 * already ("hidden") or on it ("shown"), so they are cut once and not again
 * each time. A post that does not say is taken as showing them.
 */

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

/**
 * A person's zones and whether their shared runs hide where they started
 * and finished (on unless turned off). `zones` is null when one of them
 * cannot be read as a place: a zone that cannot be applied is no reason to
 * show what it hides. Pass the transaction to hold them still.
 */
async function readRoutePrivacy({ firestore, tx, uid }) {
  const read = (ref) => (tx ? tx.get(ref) : ref.get());
  const accountRef = firestore.collection("users").doc(uid);
  const [account, zones] = await Promise.all([
    read(accountRef),
    read(accountRef.collection("privacyZones")),
  ]);
  const settings = (account.exists && account.data()) || {};
  return {
    zones: normalizeZones(zones.docs.map((zone) => zone.data() || {})),
    hideEnds: settings.hideSharedRouteEnds !== false,
  };
}

/** The first and last stretch off, or nothing left when there is too little
 *  route to take them from (`clipEnds` hands such a one back whole). */
function withoutEnds(points) {
  const clipped = clipEnds(points);
  return clipped.length < points.length ? clipped : [];
}

/** The pieces of a line that draw one. A lone point left by a cut draws
 *  nothing and still says where it is. */
function drawnPieces(points) {
  const pieces = [];
  for (const point of points) {
    if (pieces.length === 0 || point.breakBefore) pieces.push([]);
    pieces[pieces.length - 1].push(point);
  }
  return pieces
    .filter((piece) => piece.length > 1)
    .flatMap((piece, index) =>
      piece.map(({ lat, lon }, i) => ({
        lat,
        lon,
        ...(index > 0 && i === 0 ? { breakBefore: true } : {}),
      }))
    );
}

/**
 * A shared route as it may be shown now, or null when it may stay as it is.
 * @returns {null | { route: object[], ends: "hidden" | "shown" }}
 */
function recutRoute(route, ends, privacy) {
  if (!Array.isArray(route) || route.length === 0) return null;
  if (privacy.zones === null) return { route: [], ends: "hidden" };
  const trace = normalizeTrace(route);
  const zoned = cutZonesFromTrace(trace, privacy.zones);
  const cutEnds = privacy.hideEnds && ends !== "hidden";
  if (!cutEnds && zoned === trace && trace.length === route.length) return null;
  return {
    route: drawnPieces(cutEnds ? withoutEnds(zoned) : zoned),
    ends: cutEnds || ends === "hidden" ? "hidden" : "shown",
  };
}

/** The route of a run whose own track was cropped: built from the track as
 *  it is now. Its ends stay hidden if the post hid them or did not say. */
function croppedRoute(points, ends, privacy) {
  if (privacy.zones === null) return { route: [], ends: "hidden" };
  const hide = privacy.hideEnds || ends !== "shown";
  const zoned = cutZonesFromTrace(normalizeTrace(points), privacy.zones);
  const sample = sampleSharedPreview(
    hide ? withoutEnds(zoned) : zoned,
    ROUTE_PREVIEW_BUDGET
  );
  // A sample's straight lines can cross a zone the track went round.
  return {
    route: drawnPieces(cutZonesFromTrace(sample, privacy.zones)),
    ends: hide ? "hidden" : "shown",
  };
}

/** Whether a post shares a route at all: one withheld stays withheld. */
function sharesRoute(post) {
  return Array.isArray(post.routePreview) && post.routePreview.length > 1;
}

/** The fields that take a post's map image off it for good. The author's
 *  phone draws the image from the route it posted, so once the post's route
 *  is not that one, no image from that phone may be named on it again
 *  (firestore.rules, lib/photoUpload.js). */
function withoutMap(post, deleteField) {
  return {
    routeMapOff: true,
    ...(post.routeMap !== undefined ? { routeMap: deleteField() } : {}),
  };
}

/** What to change on a run's feed post, or null for nothing. */
function activityRouteChanges(post, privacy, deleteField) {
  if (post.type !== "run") return null;
  const cut = recutRoute(post.routePreview, post.routeEnds, privacy);
  if (!cut) return null;
  return {
    routePreview: cut.route,
    routeEnds: cut.ends,
    ...withoutMap(post, deleteField),
  };
}

/** A Space post's session with its route as it may be shown now. The same
 *  session, the very object, when nothing changes. */
function sessionWithRouteCut(activity, privacy) {
  if (!activity || activity.type !== "run") return activity;
  const cut = recutRoute(activity.routePreview, activity.routeEnds, privacy);
  if (!cut) return activity;
  const { routePreview: _route, routeEnds: _ends, ...rest } = activity;
  return cut.route.length > 0
    ? { ...rest, routePreview: cut.route, routeEnds: cut.ends }
    : rest;
}

/** Whether a line a phone drew, as it drew it, may still be shown. `ends`
 *  is its post's `routeEnds`. */
function lineMayBeShown(line, ends, privacy) {
  if (privacy.zones === null) return false;
  if (privacy.hideEnds && ends === "shown") return false;
  const trace = normalizeTrace(line);
  return (
    trace.length > 1 &&
    trace.length === line.length &&
    cutZonesFromTrace(trace, privacy.zones) === trace
  );
}

module.exports = {
  activityRouteChanges,
  clipEnds,
  croppedRoute,
  haversineMeters,
  lineMayBeShown,
  normalizeTrace,
  readRoutePrivacy,
  recutRoute,
  sessionWithRouteCut,
  sharesRoute,
  withoutMap,
};
