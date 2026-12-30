"use strict";

/**
 * A photo other people will see, checked before it is kept anywhere.
 *
 * The app used to put a photo in Storage and then ask for it to be screened
 * (`screenPhoto`), so an unscreened file stood where other people's posts
 * and profiles name theirs, and a client that never asked left it there
 * until the upload trigger came round. Here the bytes come to the server,
 * SafeSearch reads them, and only a photo it passes is written.
 *
 * Four kinds (lib/photoScreen.js says why a map is one of them):
 *   - `photo`, `map`: a post's own (lib/activityMedia.js reads them back).
 *     The answer is an address that names the file and opens nothing.
 *   - `space`, `profile`: a Space post's photo and a profile photo, which
 *     anyone with an account may see. The answer is a link, as it has
 *     always been; the file goes with its post or the next photo.
 *
 * What may be uploaded is what the rules took of an upload made directly:
 * a post's by its author alone, a public one only with a verified email and
 * never by a restricted account. It is asked before the screen (a paid
 * request), again before the file is written, and again after: a post or an
 * account deleted meanwhile has already had its folder emptied, so a file
 * landing then would outlive it.
 *
 * A map comes with the line it was drawn from (`line`), and is held to its
 * author's privacy settings the same three times (lib/sharedRoute.js): the
 * phone drew it with the zones it knew, before the server had the post.
 */

const { randomUUID } = require("node:crypto");
const { refusesPhoto } = require("./photoScreen");
const { lineMayBeShown, readRoutePrivacy, sharesRoute } = require("./sharedRoute");
const {
  MEDIA_LIMITS,
  MediaError,
  accountsLive,
  mediaAddress,
  mediaPath,
  normaliseMediaRequest,
} = require("./activityMedia");

/** The app's own are 1280 px and smaller JPEGs, about 1 MB at most. */
const LINKED_LIMIT = 2 * 1024 * 1024;
const LINKED_FOLDERS = Object.freeze({
  space: "space-photos",
  profile: "profile-photos",
});

/** The most points a map's line may come with. The app draws 400
 *  (ROUTE_MAP_POINTS in src/lib/runCompletion.ts). */
const MAP_LINE_MAX = 1000;

/** SafeSearch's likelihoods that let a photo through. Anything else it
 *  might answer ("UNKNOWN", a word it gains) is a photo it did not read. */
const PASSED_ADULT = new Set(["VERY_UNLIKELY", "UNLIKELY", "POSSIBLE"]);

function decodeJpeg(base64, limit) {
  if (
    typeof base64 !== "string" ||
    base64.length === 0 ||
    base64.length > Math.ceil(limit / 3) * 4 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  )
    throw new MediaError("invalid-argument");
  const bytes = Buffer.from(base64, "base64");
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isJpeg || bytes.length >= limit) throw new MediaError("invalid-argument");
  return bytes;
}

/** What is being uploaded and where it goes, or a refusal. */
function normaliseUpload(data, uid) {
  const { kind, base64 } = data && typeof data === "object" ? data : {};
  if (typeof kind === "string" && Object.hasOwn(LINKED_FOLDERS, kind))
    return {
      kind,
      path: `${LINKED_FOLDERS[kind]}/${uid}/${randomUUID()}.jpg`,
      bytes: decodeJpeg(base64, LINKED_LIMIT),
    };
  const request = normaliseMediaRequest(data);
  const { line } = data;
  if (kind === "map" && !(Array.isArray(line) && line.length <= MAP_LINE_MAX))
    throw new MediaError("invalid-argument");
  return {
    kind,
    activityId: request.activityId,
    path: mediaPath(uid, request),
    bytes: decodeJpeg(base64, MEDIA_LIMITS[kind]),
    ...(kind === "map" && { line }),
  };
}

async function assertMayUpload({ firestore, uid, emailVerified, upload }) {
  const { kind, activityId } = upload;
  const refuse = (reason) => {
    throw new MediaError("permission-denied", reason);
  };
  await firestore.runTransaction(async (tx) => {
    if (!(await accountsLive({ firestore, tx, uids: [uid] }))) refuse();
    if (kind === "profile") return;
    if (kind !== "map" && emailVerified !== true) refuse("email-unverified");
    let seenByOthers = true;
    if (activityId) {
      const snap = await tx.get(firestore.doc(`activities/${activityId}`));
      const activity = snap.exists ? snap.data() : null;
      if (activity?.authorId !== uid) refuse();
      if (
        kind === "map" &&
        (!sharesRoute(activity) ||
          activity.routeMapOff === true ||
          !lineMayBeShown(
            upload.line,
            activity.routeEnds,
            await readRoutePrivacy({ firestore, tx, uid })
          ))
      )
        refuse();
      seenByOthers = activity.visibility !== "private";
    }
    if (
      seenByOthers &&
      (await tx.get(firestore.doc(`globalRestrictedUids/${uid}`))).exists
    )
      refuse("restricted");
  });
}

/** The generation a write must replace: a map is made again when its route
 *  is, under the same name; nothing else ever overwrites a file. */
async function generationToReplace(file, kind) {
  if (kind !== "map") return 0;
  try {
    const [metadata] = await file.getMetadata();
    return metadata.generation;
  } catch (err) {
    if (err && Number(err.code) === 404) return 0;
    throw err;
  }
}

/**
 * Screen a photo and keep it. Answers `{ ok: false }` for one refused as
 * nudity, which is kept nowhere, and `{ ok: true, url, path }` for one that
 * may be used. `recordPass` notes the file for the upload trigger, so it is
 * not screened twice; it answers false when the trigger has already dropped
 * the file on the owner's day of screens.
 */
async function uploadPhoto({
  firestore,
  bucket,
  uid,
  emailVerified,
  upload,
  screen,
  recordPass,
}) {
  const may = () => assertMayUpload({ firestore, uid, emailVerified, upload });
  const { kind, path, bytes } = upload;
  await may();

  let annotation;
  try {
    annotation = await screen(bytes);
  } catch {
    throw new MediaError("unavailable");
  }
  if (refusesPhoto(annotation)) return { ok: false };
  if (!PASSED_ADULT.has(annotation?.adult)) throw new MediaError("unavailable");
  await may();

  const linked = Object.hasOwn(LINKED_FOLDERS, kind);
  const token = linked ? randomUUID() : null;
  const file = bucket.file(path);
  let generation;
  try {
    await file.save(bytes, {
      resumable: false,
      preconditionOpts: {
        ifGenerationMatch: await generationToReplace(file, kind),
      },
      metadata: {
        contentType: "image/jpeg",
        cacheControl: linked
          ? "public, max-age=31536000, immutable"
          : "private, no-store, max-age=0",
        ...(linked && { metadata: { firebaseStorageDownloadTokens: token } }),
      },
    });
    generation = String(file.metadata.generation);
  } catch (err) {
    throw new MediaError(
      err && Number(err.code) === 412 ? "aborted" : "unavailable"
    );
  }

  try {
    await may();
    if (!(await recordPass({ path, generation })))
      throw new MediaError("resource-exhausted");
  } catch (err) {
    // This write's own file and no newer one. If it cannot be taken back
    // the caller still hears that the photo was not added.
    await bucket
      .file(path, {
        generation,
        preconditionOpts: { ifGenerationMatch: generation },
      })
      .delete({ ignoreNotFound: true })
      .catch(() => {});
    throw err instanceof MediaError ? err : new MediaError("unavailable");
  }
  const address = mediaAddress(bucket.name, path);
  return {
    ok: true,
    path,
    url: linked ? `${address}?alt=media&token=${token}` : address,
  };
}

module.exports = { LINKED_LIMIT, MAP_LINE_MAX, normaliseUpload, uploadPhoto };
