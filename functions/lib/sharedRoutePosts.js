"use strict";

/**
 * Every route a person has shared, cut again after they tighten their
 * privacy: a zone added or moved, or route ends hidden again
 * (lib/sharedRoute.js has the rules).
 *
 * Posts are found by their author, not through the runs that name them: a
 * run is linked to its post in a second write, which may not have landed,
 * and a Space post is linked to nothing. Each post is decided in its own
 * transaction, on the post and the settings as they are then, so two zones
 * added together cannot undo each other and a run of this that stops part
 * way is finished by the next.
 *
 * A post's map image is drawn from more of the run than the post keeps (400
 * points to its 20), so a zone can fall on the image and miss the post's
 * own points. For a zone near the route the run itself is asked; a run that
 * cannot be found keeps no image.
 */

const { FieldPath } = require("./adminSdk").firestore;
const { deleteRouteMapFiles } = require("./routeMapFiles");
const {
  activityRouteChanges,
  clipEnds,
  haversineMeters,
  lineMayBeShown,
  normalizeTrace,
  readRoutePrivacy,
  sessionWithRouteCut,
  sharesRoute,
  withoutMap,
} = require("./sharedRoute");

const PAGE = 300;
/** Posts decided at once. */
const AT_ONCE = 8;
const SPACE_POST_PATH = /^spaces\/[^/]+\/posts\/[^/]+$/;

/** Whether a zone could touch the post's image though it misses the post's
 *  own points. Between two of those the run went no further away than half
 *  its whole distance. */
function zoneNearRoute(post, zones) {
  const metres = Number(post.distance);
  const reach = Number.isFinite(metres) && metres > 0 ? metres / 2 : Infinity;
  const points = normalizeTrace(post.routePreview);
  return zones.some((zone) =>
    points.some(
      (p) =>
        haversineMeters(p.lat, p.lon, zone.lat, zone.lon) <=
        zone.radiusMeters * 1.01 + reach
    )
  );
}

const mapInQuestion = (post, zones) =>
  post.type === "run" &&
  post.routeMapOff !== true &&
  sharesRoute(post) &&
  zoneNearRoute(post, zones);

/** Whether the image drawn from the post's run may stay. */
async function mapMayStay({ firestore, tx, uid, activityId, post, privacy }) {
  const runs = await tx.get(
    firestore
      .collection("users")
      .doc(uid)
      .collection("runs")
      .where("sharedActivityId", "==", activityId)
      .limit(1)
  );
  const run = runs.docs[0] && runs.docs[0].data();
  const trace = normalizeTrace(run && run.points);
  return lineMayBeShown(
    post.routeEnds === "shown" ? trace : clipEnds(trace),
    post.routeEnds,
    privacy
  );
}

async function recutActivity({ firestore, ref, uid, deleteField }) {
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const post = snap.exists ? snap.data() || {} : null;
    if (!post || post.authorId !== uid) return false;
    const privacy = await readRoutePrivacy({ firestore, tx, uid });
    let changes = activityRouteChanges(post, privacy, deleteField);
    if (
      !changes &&
      mapInQuestion(post, privacy.zones) &&
      !(await mapMayStay({
        firestore,
        tx,
        uid,
        activityId: ref.id,
        post,
        privacy,
      }))
    )
      changes = withoutMap(post, deleteField);
    if (!changes) return false;
    tx.update(ref, changes);
    return true;
  });
}

async function recutSpacePost({ firestore, ref, uid }) {
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const post = snap.exists ? snap.data() || {} : null;
    if (!post || post.authorId !== uid) return false;
    const privacy = await readRoutePrivacy({ firestore, tx, uid });
    const activity = sessionWithRouteCut(post.activity, privacy);
    if (activity === post.activity) return false;
    tx.update(ref, { activity });
    return true;
  });
}

async function eachDoc(query, visit) {
  const ordered = query.orderBy(FieldPath.documentId()).limit(PAGE);
  let page = await ordered.get();
  while (page.docs.length > 0) {
    for (let i = 0; i < page.docs.length; i += AT_ONCE)
      await Promise.all(page.docs.slice(i, i + AT_ONCE).map(visit));
    if (page.docs.length < PAGE) return;
    page = await ordered.startAfter(page.docs[page.docs.length - 1]).get();
  }
}

/**
 * @returns {Promise<{ posts: number, spacePosts: number }>} how many changed
 */
async function recutSharedRoutes({
  firestore,
  uid,
  getBucket,
  deleteField,
  logger,
}) {
  // Which posts to open a transaction for. Each reads the settings again.
  const privacy = await readRoutePrivacy({ firestore, uid });
  const changed = { posts: 0, spacePosts: 0 };

  await eachDoc(
    firestore.collection("activities").where("authorId", "==", uid),
    async (doc) => {
      const post = doc.data() || {};
      const look =
        activityRouteChanges(post, privacy, deleteField) !== null ||
        mapInQuestion(post, privacy.zones || []);
      const cut =
        look &&
        (await recutActivity({ firestore, ref: doc.ref, uid, deleteField }));
      if (cut) changed.posts += 1;
      // Every time, not only when this pass took it off: a delete that
      // failed is tried again by the retry, which finds the post done.
      if (cut || post.routeMapOff === true)
        await deleteRouteMapFiles({
          data: { ...post, routeMapOff: true },
          activityId: doc.id,
          getBucket,
          logger,
        });
    }
  );

  await eachDoc(
    firestore.collectionGroup("posts").where("authorId", "==", uid),
    async (doc) => {
      const { activity } = doc.data() || {};
      if (
        !SPACE_POST_PATH.test(doc.ref.path) ||
        sessionWithRouteCut(activity, privacy) === activity
      )
        return;
      if (await recutSpacePost({ firestore, ref: doc.ref, uid }))
        changed.spacePosts += 1;
    }
  );
  return changed;
}

module.exports = { recutSharedRoutes };
