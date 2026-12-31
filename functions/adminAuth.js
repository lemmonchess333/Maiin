/**
 * Who may use the moderation page, asked by every moderation callable.
 *
 * Two levels:
 *   - The owner: whoever ADMIN_UIDS names. Nothing in the app changes that
 *     list. Only the owner sees and changes who the moderators are.
 *   - A moderator: an account the owner added in the app. Their record is
 *     `users/{uid}/_engine/moderator`, written by lib/moderators.js alone
 *     and read here on every call, so a removal works at once.
 *
 * Provisioned via the ADMIN_UIDS environment variable (comma-
 * separated). Non-secret, so a plain env var (`.env`/`--set-env-vars`)
 * is sufficient — no Secret Manager binding required:
 *
 *   # functions/.env (or deploy-time --set-env-vars)
 *   ADMIN_UIDS=uid1,uid2,uid3
 *
 * Or for local dev / emulator runs:
 *
 *   ADMIN_UIDS=uid1,uid2 firebase emulators:start
 *
 * (Pre-v7 this also read functions.config().admin.uids; that runtime
 * config API was shut down 2025-12-31 and throws under
 * firebase-functions v7, so the env var is now the sole source.)
 *
 * The check is the canonical trust boundary — the client's own
 * (src/lib/adminAuth.ts and src/hooks/useModeratorAccess.ts) gate UI
 * visibility only; anyone else hitting the callable directly via curl
 * still fails the server check.
 */

const functions = require("firebase-functions/v1");

/**
 * Parse the admin-uid allowlist from process.env.ADMIN_UIDS.
 * Comma-separated, whitespace tolerant. Returns a Set for O(1)
 * lookup. Empty when unset — the gate fails closed (every
 * callable rejects).
 */
function getAdminUidAllowlist() {
  const raw = process.env.ADMIN_UIDS || "";
  const list = String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(list);
}

/**
 * Predicate: is this uid in the admin allowlist, the owner's?
 * Empty allowlist → always false (fail-closed). Non-string uid
 * → false. Otherwise membership against the Set.
 */
function isAdminUid(uid) {
  if (typeof uid !== "string" || !uid) return false;
  return getAdminUidAllowlist().has(uid);
}

/** What the record of someone the owner added says. */
const MODERATOR = "moderator";

/** In the account's own server-only records, which go with the account. */
const moderatorRef = (firestore, uid) =>
  firestore.doc(`users/${uid}/_engine/moderator`);

/** Whether a read of `moderatorRef` found someone the owner added. */
const isModeratorRecord = (snap) =>
  snap.exists && (snap.data() || {}).role === MODERATOR;

/**
 * Callable guard for what only the owner does. Throws an HttpsError matching
 * the standard Firebase Functions error shape so the client SDK surfaces a
 * recognisable error code. Uses 'permission-denied' (not
 * 'unauthenticated') so the gate distinguishes "you're signed
 * in but not authorised" from "you're not signed in at all" —
 * the latter has its own preceding check.
 */
function assertOwnerCallable(uid) {
  if (!isAdminUid(uid)) {
    throw new functions.https.HttpsError(
      "permission-denied",
      "Only the owner can see or change who the moderators are."
    );
  }
}

/**
 * Callable guard for everything else on the moderation page: the owner, or
 * a moderator the owner added. A record that cannot be read refuses, like a
 * missing one. `tx` reads it with a transaction's own reads.
 *
 * Caller pattern:
 *   if (!context.auth) throw new functions.https.HttpsError("unauthenticated", ...);
 *   await assertModeratorCallable(admin.firestore(), context.auth.uid);
 *   // ... moderation work ...
 */
async function assertModeratorCallable(firestore, uid, tx) {
  if (isAdminUid(uid)) return;
  if (typeof uid === "string" && uid) {
    const ref = moderatorRef(firestore, uid);
    if (isModeratorRecord(await (tx ? tx.get(ref) : ref.get()))) return;
  }
  throw new functions.https.HttpsError(
    "permission-denied",
    "You’re not a moderator, so you can’t do this."
  );
}

/** Whether `byUid` may decide about something of `aboutUid`'s. A moderator
 *  never judges their own: another one, or the owner, does. */
function mayDecideAbout(byUid, aboutUid) {
  return byUid !== aboutUid || isAdminUid(byUid);
}

module.exports = {
  MODERATOR,
  getAdminUidAllowlist,
  isAdminUid,
  isModeratorRecord,
  moderatorRef,
  assertOwnerCallable,
  assertModeratorCallable,
  mayDecideAbout,
};
