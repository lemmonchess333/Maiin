/**
 * GOALS-CORE-01 (slice 3) — server-owned Goal Space membership.
 *
 * The rules lock goalSpaces/{id} and members/{uid} to `write: if
 * false`: THIS module (Admin SDK, bypasses rules) is the only writer,
 * so a client can never forge membership, counts, or another member's
 * status. House pattern: injected-firestore lib (unit-testable with
 * stubs) + thin index.js callable wiring with maxInstances caps.
 *
 * Locked constraints (GsPb1): invite-only, 2–8 members, no public
 * discovery; blocked pairs cannot share a Circle; free at launch (no
 * entitlement gate). Every read-modify-write runs in a transaction
 * (at-least-once / concurrent callable invocations), and memberCount
 * is maintained server-side only.
 *
 * Invite model: the space doc carries a server-generated inviteCode.
 * Space docs are member-only readable, so the code never leaks via
 * reads — the owner shares it out-of-band (link/message). Joining
 * requires the current code, made in the last INVITE_CODE_TTL_DAYS
 * days. The owner makes a new one at any time
 * (renewGoalSpaceInviteCode), and the one it replaces stops working at
 * once. Expiry gates joining only: nobody already in a Circle is
 * affected by it.
 *
 * A code made before codes carried an expiry was made with its Circle
 * (nothing could replace one then), so its age is the Circle's: it
 * expires INVITE_CODE_TTL_DAYS after the Circle's createdAt. No
 * migration, and an old code cannot stay valid for good.
 *
 * An owner who leaves hands the Circle on (leaveGoalSpace): to the
 * member still in it who joined earliest and can take it on, so a group
 * of friends is not ended because the one who started it went. Only
 * with nobody to take it does the Circle end.
 */

const admin = require("./adminSdk");
const { isCalendarDate } = require("./dateUtils");
const { displayNameRefusal } = require("./objectionableText");
const { isDocumentId } = require("./documentId");
const { carriedName } = require("./identityResync");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { transactionAccountsLive } = require("./deletionTransactionGuard");

const GOAL_SPACE_MAX_MEMBERS = 8;
const GOAL_SPACE_TEXT_MAX = 200;
/** The longest id a phone may give a Circle it starts, as a Space post's. */
const GOAL_SPACE_ID_MAX = 128;
/** How long an invite code works after it is made. Mirrored by
 *  src/features/goalSpace/inviteCode.ts (inviteCode.cross.test.ts). */
const INVITE_CODE_TTL_DAYS = 7;
const INVITE_CODE_TTL_MS = INVITE_CODE_TTL_DAYS * 86_400_000;
/** How many fresh codes to try before giving up on a collision. */
const CODE_ATTEMPTS = 6;
const GOAL_SPACE_TYPES = Object.freeze([
  "race",
  "strength_block",
  "body_composition",
  "nutrition_consistency",
  "hybrid",
]);

/** Typed error the callable wrappers map to HttpsError codes. */
class GoalSpaceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // "invalid-argument" | "not-found" | "permission-denied" | "failed-precondition"
  }
}

function sanitizeDisplay(value, fallback) {
  if (typeof value !== "string" || value.trim().length === 0) return fallback;
  return value.trim().slice(0, GOAL_SPACE_TEXT_MAX);
}

/**
 * When a Circle's current invite code stops working, in ms. A code
 * stamped with its expiry uses it; an older one is as old as its Circle.
 * A Circle with neither reads as expired, so a code of unknown age lets
 * nobody in; its owner can make a new one.
 */
function inviteCodeExpiresAt(space) {
  const stamped = space && space.inviteCodeExpiresAt;
  if (typeof stamped === "number" && Number.isFinite(stamped)) return stamped;
  const made = space && space.createdAt;
  if (typeof made === "number" && Number.isFinite(made)) {
    return made + INVITE_CODE_TTL_MS;
  }
  return 0;
}

// Short human-shareable invite codes. A pasted/typed code is normalised
// by upper-casing and dropping every non-alphanumeric char, so the
// display form (`K7P4-9M2H`), a bare form (`K7P49M2H`), and stray spaces
// all resolve to the same stored key.
function normalizeInviteCode(value) {
  if (typeof value !== "string") return "";
  return value.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** A code no Circle has, read in the transaction that will take it, so two
 *  Circles started at once cannot both get it. */
async function freeInviteCode({ tx, firestore, makeCode }) {
  for (let i = 0; i < CODE_ATTEMPTS; i++) {
    const code = normalizeInviteCode(makeCode());
    if (!code) continue;
    const taken = await tx.get(firestore.doc(`goalSpaceInvites/${code}`));
    if (!taken.exists) return code;
  }
  throw new GoalSpaceError("internal", "could not allocate invite code");
}

/**
 * The name and photo a Circle copies for the person starting or joining
 * it: their public profile's, the ones every other member could already
 * see, never the private user document's (which the rules let its owner
 * fill with anything) nor the request's.
 */
async function callerIdentity(firestore, uid) {
  const snap = await firestore.doc(`users/${uid}/public/profile`).get();
  const data = (snap.exists && snap.data()) || {};
  return { displayName: data.displayName, photoURL: data.photoURL };
}

/**
 * A member as the Circle shows them. The name is held to the rules every
 * social copy keeps (identityResync carries a new one here by the same
 * rule): trimmed, cut to the shared display-name length, and treated as
 * none when the word filter refuses it. None reads as "Member". The photo
 * is kept only when it is one a public profile may show.
 */
function memberDoc({ uid, displayName, photoURL, role, now }) {
  return {
    uid,
    displayName: carriedName(displayName) || "Member",
    photoURL: publicPhotoUrl(photoURL) || null,
    role,
    joinedAt: now,
  };
}

/**
 * Both-direction block check between `uid` and every existing member.
 * ≤8 members → ≤16 point reads; runs inside the join transaction so
 * membership can't change underneath it.
 */
async function assertNoBlockedPair({ tx, firestore, uid, memberUids }) {
  for (const other of memberUids) {
    if (other === uid) continue;
    const [a, b] = await Promise.all([
      tx.get(firestore.doc(`blocks/${uid}/users/${other}`)),
      tx.get(firestore.doc(`blocks/${other}/users/${uid}`)),
    ]);
    if (a.exists || b.exists) {
      throw new GoalSpaceError(
        "permission-denied",
        "blocked-pair: cannot share a Circle"
      );
    }
  }
}

/**
 * A Circle's name as it is stored, or a refusal: trimmed, cut to
 * GOAL_SPACE_TEXT_MAX, and held to the word filter a display name is, with
 * the same sentence, because everyone invited reads it. Starting a Circle
 * and renaming one (Run27 call 11) both use it, so a name is held to one
 * rule however it was written.
 */
function circleName(value) {
  const title = sanitizeDisplay(value, null);
  if (!title) {
    throw new GoalSpaceError("invalid-argument", "title required");
  }
  const refusal = displayNameRefusal(title);
  if (refusal) throw new GoalSpaceError("invalid-argument", refusal);
  return title;
}

/**
 * Create a Circle, once: space doc + owner membership + 'joined' event +
 * its invite code, in one transaction. `makeId` injected for testability.
 *
 * `input.spaceId` is the phone's own, made once per draft, so a Circle
 * started again because the answer was lost is the one already there,
 * answered with the code it has now. Only to its owner while it is live:
 * the code lets a person in. Without an id, `makeId` names the Circle.
 */
async function createGoalSpace({
  firestore,
  uid,
  displayName,
  photoURL,
  input,
  now,
  makeId,
  makeCode,
}) {
  if (!GOAL_SPACE_TYPES.includes(input?.type)) {
    throw new GoalSpaceError("invalid-argument", "unknown goal space type");
  }
  const title = circleName(input.title);
  // Same validator as the `continue` path in goalSpaceLifecycle: the two
  // write paths for this one field disagreed, and create was the weaker —
  // regex only, so a 30 February was stored verbatim. Create's contract is
  // unchanged (targetDate is optional; anything unusable becomes null), it
  // just no longer counts an impossible day as usable.
  const targetDate = isCalendarDate(input.targetDate)
    ? input.targetDate
    : null;

  const spaceId = input.spaceId ?? makeId();
  if (!isDocumentId(spaceId) || spaceId.length > GOAL_SPACE_ID_MAX) {
    throw new GoalSpaceError("invalid-argument", "bad spaceId");
  }
  const spaceRef = firestore.doc(`goalSpaces/${spaceId}`);
  return firestore.runTransaction(async (tx) => {
    const existing = await tx.get(spaceRef);
    if (existing.exists) {
      const space = existing.data();
      if (space.ownerId !== uid || space.active !== true) {
        throw new GoalSpaceError("invalid-argument", "bad spaceId");
      }
      return {
        spaceId,
        inviteCode: space.inviteCode,
        inviteCodeExpiresAt: inviteCodeExpiresAt(space),
      };
    }
    const expiresAt = now + INVITE_CODE_TTL_MS;
    // Short, human-shareable invite code (e.g. "K7P4-9M2H") — reserved via a
    // server-only goalSpaceInvites/{code} lookup so the shared string is just
    // the code, not spaceId.token. Falls back to makeId() if no makeCode is
    // injected (keeps older callers/tests working — legacy UUID codes still
    // join via the explicit spaceId+inviteCode path).
    let inviteCode;
    if (makeCode) {
      inviteCode = await freeInviteCode({ tx, firestore, makeCode });
      tx.set(firestore.doc(`goalSpaceInvites/${inviteCode}`), {
        spaceId,
        createdAt: now,
        expiresAt,
      });
    } else {
      inviteCode = makeId();
    }
    tx.set(spaceRef, {
      id: spaceId,
      type: input.type,
      title,
      visibility: "invite_only",
      ownerId: uid,
      memberCount: 1,
      maxMembers: GOAL_SPACE_MAX_MEMBERS,
      targetDate,
      active: true,
      inviteCode,
      inviteCodeExpiresAt: expiresAt,
      createdAt: now,
    });
    tx.set(
      firestore.doc(`goalSpaces/${spaceId}/members/${uid}`),
      memberDoc({ uid, displayName, photoURL, role: "owner", now })
    );
    tx.set(firestore.doc(`goalSpaces/${spaceId}/events/${makeId()}`), {
      uid,
      kind: "joined",
      text: null,
      weekKey: null,
      createdAt: now,
    });
    // Journey link (users/{uid}/journeys/{spaceId}) — the member's
    // owner-only index of their Circles. Server-maintained here so the
    // client can list its circles via the existing journeys rules with
    // no collection-group read surface.
    tx.set(firestore.doc(`users/${uid}/journeys/${spaceId}`), {
      id: spaceId,
      type: input.type,
      title,
      goalSpaceId: spaceId,
      targetDate,
      createdAt: now,
    });
    return { spaceId, inviteCode, inviteCodeExpiresAt: expiresAt };
  });
}

/** Join via invite code — expiry + capacity + blocked-pair + idempotency. */
async function joinGoalSpace({
  firestore,
  uid,
  displayName,
  photoURL,
  spaceId,
  inviteCode,
  code,
  now,
  makeId,
}) {
  await firestore.runTransaction(async (tx) => {
    // Resolve the (spaceId, inviteCode) pair from any of the accepted
    // forms: explicit legacy fields, a legacy combined "spaceId.token"
    // string, or a short code that maps to a space via the lookup.
    let sid = spaceId;
    let ic = inviteCode;
    // A short code found in the lookup was made for that Circle, so when
    // it is no longer the Circle's code it was replaced, not mistyped.
    let viaLookup = false;
    if (
      (typeof sid !== "string" || typeof ic !== "string") &&
      typeof code === "string"
    ) {
      const raw = code.trim();
      const dot = raw.indexOf(".");
      if (dot > 0) {
        sid = raw.slice(0, dot).trim();
        ic = raw.slice(dot + 1).trim();
      } else {
        const norm = normalizeInviteCode(raw);
        if (norm) {
          const look = await tx.get(firestore.doc(`goalSpaceInvites/${norm}`));
          if (look.exists && typeof look.data().spaceId === "string") {
            sid = look.data().spaceId;
            ic = norm;
            viaLookup = true;
          }
        }
      }
    }
    // The Circle's id comes from the request (or the code it typed), and
    // names one document: a "/" would point the join somewhere else.
    if (!isDocumentId(sid) || typeof ic !== "string") {
      throw new GoalSpaceError("invalid-argument", "invite code required");
    }

    const spaceRef = firestore.doc(`goalSpaces/${sid}`);
    const spaceSnap = await tx.get(spaceRef);
    if (!spaceSnap.exists) {
      throw new GoalSpaceError("not-found", "no such circle");
    }
    const space = spaceSnap.data();
    if (space.active !== true) {
      throw new GoalSpaceError("failed-precondition", "circle inactive");
    }
    const current = space.inviteCode === ic;
    if (!current && !viaLookup) {
      throw new GoalSpaceError("permission-denied", "bad invite");
    }
    const selfSnap = await tx.get(
      firestore.doc(`goalSpaces/${sid}/members/${uid}`)
    );
    // Idempotent re-join: no-op. Before the expiry check, so a member is
    // never told their own Circle's code has run out.
    if (selfSnap.exists) return;
    if (!current || now >= inviteCodeExpiresAt(space)) {
      throw new GoalSpaceError("failed-precondition", "invite expired");
    }
    if (space.memberCount >= (space.maxMembers ?? GOAL_SPACE_MAX_MEMBERS)) {
      throw new GoalSpaceError("failed-precondition", "circle full");
    }
    const membersSnap = await tx.get(
      firestore.collection(`goalSpaces/${sid}/members`)
    );
    const memberUids = membersSnap.docs.map((d) => d.id);
    await assertNoBlockedPair({ tx, firestore, uid, memberUids });

    tx.set(
      firestore.doc(`goalSpaces/${sid}/members/${uid}`),
      memberDoc({ uid, displayName, photoURL, role: "member", now })
    );
    tx.update(spaceRef, { memberCount: space.memberCount + 1 });
    tx.set(firestore.doc(`goalSpaces/${sid}/events/${makeId()}`), {
      uid,
      kind: "joined",
      text: null,
      weekKey: null,
      createdAt: now,
    });
    tx.set(firestore.doc(`users/${uid}/journeys/${sid}`), {
      id: sid,
      type: space.type,
      title: space.title,
      goalSpaceId: sid,
      targetDate: space.targetDate ?? null,
      createdAt: now,
    });
  });
}

/**
 * A new invite code for a Circle, from its owner, at any time: the code
 * it replaces stops working at once, and the new one works for
 * INVITE_CODE_TTL_DAYS. One transaction reads the Circle, finds a free
 * code and writes both, so a refusal leaves nothing behind.
 *
 * The replaced code's lookup is kept. It still names the Circle, which
 * is how a join with it is told the code has expired rather than that
 * it was mistyped; it lets nobody in, because joining needs the
 * Circle's current code.
 */
async function renewGoalSpaceInviteCode({
  firestore,
  uid,
  spaceId,
  now,
  makeCode,
}) {
  if (!isDocumentId(spaceId)) {
    throw new GoalSpaceError("invalid-argument", "spaceId required");
  }
  return firestore.runTransaction(async (tx) => {
    const spaceRef = firestore.doc(`goalSpaces/${spaceId}`);
    const spaceSnap = await tx.get(spaceRef);
    if (!spaceSnap.exists) {
      throw new GoalSpaceError("not-found", "no such circle");
    }
    const space = spaceSnap.data();
    if (space.ownerId !== uid) {
      throw new GoalSpaceError("permission-denied", "owner only");
    }
    if (space.active !== true) {
      throw new GoalSpaceError("failed-precondition", "circle inactive");
    }
    let code = null;
    for (let i = 0; i < CODE_ATTEMPTS && code === null; i++) {
      const candidate = normalizeInviteCode(makeCode());
      if (!candidate || candidate === space.inviteCode) continue;
      const taken = await tx.get(
        firestore.doc(`goalSpaceInvites/${candidate}`)
      );
      if (!taken.exists) code = candidate;
    }
    if (code === null) {
      throw new GoalSpaceError("internal", "could not allocate invite code");
    }
    const inviteCodeExpiresAt = now + INVITE_CODE_TTL_MS;
    tx.set(firestore.doc(`goalSpaceInvites/${code}`), {
      spaceId,
      createdAt: now,
      expiresAt: inviteCodeExpiresAt,
    });
    tx.update(spaceRef, { inviteCode: code, inviteCodeExpiresAt });
    return { inviteCode: code, inviteCodeExpiresAt };
  });
}

/**
 * The members who could take a Circle on when `departingUid` (its owner)
 * leaves, in the order they are offered it: who joined earliest, then by
 * uid, so the same Circle always passes to the same person. A member with
 * no join time comes after every one with one. Mirrored by the app's
 * src/features/goalSpace/circleHeir.ts (circleHeir.cross.test.ts), which
 * names the heir on the owner's Leave.
 */
function heirOrder(members, departingUid) {
  const joined = (m) =>
    typeof m.joinedAt === "number" && Number.isFinite(m.joinedAt)
      ? m.joinedAt
      : Infinity;
  return members
    .filter((m) => m && typeof m.uid === "string" && m.uid !== departingUid)
    .sort((a, b) => {
      const ja = joined(a);
      const jb = joined(b);
      if (ja !== jb) return ja < jb ? -1 : 1;
      return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
    })
    .map((m) => m.uid);
}

/**
 * Whether a member can take a Circle on: not restricted (a restricted
 * account reaches no one, and owning a Circle is handing out its way in)
 * and not an account being deleted. Read in the leave's transaction.
 */
async function canTakeCircleOn({ tx, firestore, uid }) {
  const restricted = await tx.get(firestore.doc(`globalRestrictedUids/${uid}`));
  if (restricted.exists) return false;
  return transactionAccountsLive({ firestore, tx, uids: [uid] });
}

/**
 * Take the week off everyone in a Circle that is ending, and what they said
 * of it, in the transaction that ends it: an ended Circle shows neither, and
 * its switch for hiding them is gone. `members` are their places, read in
 * `tx`.
 */
function takeWeeksOff(tx, members) {
  const gone = admin.firestore.FieldValue.delete();
  for (const member of members) {
    const { week, status } = member.data() || {};
    if (week || status) tx.update(member.ref, { week: gone, status: gone });
  }
}

/**
 * Leave a Circle. When the owner leaves a live Circle it passes, in the
 * same transaction, to the first member in `heirOrder` who can take it on
 * (`canTakeCircleOn`): `ownerId` moves to them and their member row says
 * owner, so everything only the owner may do (rename, remove a member, a
 * new invite code, the finish line) is theirs at once. Its name and its
 * invite code stay: the Circle goes on. With nobody to take it the Circle
 * ends (`takeWeeksOff`), and an ended Circle stays ended whoever leaves it.
 *
 * Returns { heirUid }: who the Circle passed to, or null when it did not
 * pass (a member leaving, the Circle ending, or a leave already done), so
 * the caller can tell them (circleHandOn.js).
 */
async function leaveGoalSpace({ firestore, uid, spaceId }) {
  if (!isDocumentId(spaceId)) {
    throw new GoalSpaceError("invalid-argument", "spaceId required");
  }
  return firestore.runTransaction(async (tx) => {
    const spaceRef = firestore.doc(`goalSpaces/${spaceId}`);
    const spaceSnap = await tx.get(spaceRef);
    if (!spaceSnap.exists) {
      throw new GoalSpaceError("not-found", "no such circle");
    }
    const memberRef = firestore.doc(`goalSpaces/${spaceId}/members/${uid}`);
    const memberSnap = await tx.get(memberRef);
    if (!memberSnap.exists) return { heirUid: null }; // idempotent
    const space = spaceSnap.data();
    const owner = space.ownerId === uid;
    let heirUid = null;
    if (owner && space.active === true) {
      const membersSnap = await tx.get(
        firestore.collection(`goalSpaces/${spaceId}/members`)
      );
      const members = membersSnap.docs.map((d) => ({
        ...(d.data() || {}),
        uid: d.id,
      }));
      for (const candidate of heirOrder(members, uid)) {
        if (await canTakeCircleOn({ tx, firestore, uid: candidate })) {
          heirUid = candidate;
          break;
        }
      }
      if (!heirUid)
        takeWeeksOff(
          tx,
          membersSnap.docs.filter((d) => d.id !== uid)
        );
    }
    tx.delete(memberRef);
    tx.delete(firestore.doc(`users/${uid}/journeys/${spaceId}`));
    const update = { memberCount: Math.max(0, space.memberCount - 1) };
    if (heirUid) {
      update.ownerId = heirUid;
      tx.update(firestore.doc(`goalSpaces/${spaceId}/members/${heirUid}`), {
        role: "owner",
      });
    } else if (owner) {
      update.active = false;
    }
    tx.update(spaceRef, update);
    return { heirUid };
  });
}

/** Owner-only member removal. Rotates the Circle's invite code atomically
 *  while the Circle is active so a removed member cannot immediately re-join
 *  using the code they already hold. */
async function removeGoalSpaceMember({
  firestore,
  uid,
  spaceId,
  memberUid,
  now = Date.now(),
  makeCode,
}) {
  if (!isDocumentId(spaceId)) {
    throw new GoalSpaceError("invalid-argument", "spaceId required");
  }
  if (!isDocumentId(memberUid) || memberUid === uid) {
    throw new GoalSpaceError("invalid-argument", "memberUid required");
  }
  await firestore.runTransaction(async (tx) => {
    const spaceRef = firestore.doc(`goalSpaces/${spaceId}`);
    const spaceSnap = await tx.get(spaceRef);
    if (!spaceSnap.exists) {
      throw new GoalSpaceError("not-found", "no such circle");
    }
    const space = spaceSnap.data();
    if (space.ownerId !== uid) {
      throw new GoalSpaceError("permission-denied", "owner only");
    }
    const memberRef = firestore.doc(
      `goalSpaces/${spaceId}/members/${memberUid}`
    );
    const memberSnap = await tx.get(memberRef);
    if (!memberSnap.exists) return; // idempotent
    const update = { memberCount: Math.max(0, space.memberCount - 1) };
    if (space.active === true && typeof makeCode === "function") {
      let nextCode = null;
      for (let i = 0; i < CODE_ATTEMPTS && nextCode === null; i++) {
        const candidate = normalizeInviteCode(makeCode());
        if (!candidate || candidate === space.inviteCode) continue;
        const taken = await tx.get(
          firestore.doc(`goalSpaceInvites/${candidate}`)
        );
        if (!taken.exists) nextCode = candidate;
      }
      if (nextCode !== null) {
        const inviteCodeExpiresAt = now + INVITE_CODE_TTL_MS;
        tx.set(firestore.doc(`goalSpaceInvites/${nextCode}`), {
          spaceId,
          createdAt: now,
          expiresAt: inviteCodeExpiresAt,
        });
        update.inviteCode = nextCode;
        update.inviteCodeExpiresAt = inviteCodeExpiresAt;
      }
    }
    tx.delete(memberRef);
    tx.delete(firestore.doc(`users/${memberUid}/journeys/${spaceId}`));
    tx.update(spaceRef, update);
  });
}

/**
 * Rename a Circle (Run27 call 11): its owner, while it is live, under the
 * rule a new Circle's name meets (`circleName`). The name lives on the
 * Circle, which every member reads, so the Together row, the sheets and an
 * invite shared after it all read the new one. Its one copy is each
 * member's journey link (users/{uid}/journeys/{spaceId}.title), changed in
 * the same transaction; a link already gone (a member leaving or deleting
 * their account) is not made again. No notification carries a Circle's
 * name, so none needs changing, and none is sent.
 *
 * Returns { title, changed }: the stored name, and whether it is new.
 */
async function renameGoalSpace({ firestore, uid, spaceId, title }) {
  if (!isDocumentId(spaceId)) {
    throw new GoalSpaceError("invalid-argument", "spaceId required");
  }
  const name = circleName(title);
  return firestore.runTransaction(async (tx) => {
    const spaceRef = firestore.doc(`goalSpaces/${spaceId}`);
    const spaceSnap = await tx.get(spaceRef);
    if (!spaceSnap.exists) {
      throw new GoalSpaceError("not-found", "no such circle");
    }
    const space = spaceSnap.data();
    if (space.ownerId !== uid) {
      throw new GoalSpaceError("permission-denied", "owner only");
    }
    if (space.active !== true) {
      throw new GoalSpaceError("failed-precondition", "circle inactive");
    }
    if (space.title === name) return { title: name, changed: false };
    const membersSnap = await tx.get(
      firestore.collection(`goalSpaces/${spaceId}/members`)
    );
    const links = membersSnap.docs.map((d) =>
      firestore.doc(`users/${d.id}/journeys/${spaceId}`)
    );
    const linkSnaps = await Promise.all(links.map((ref) => tx.get(ref)));
    tx.update(spaceRef, { title: name });
    linkSnaps.forEach((snap, i) => {
      if (snap.exists) tx.update(links[i], { title: name });
    });
    return { title: name, changed: true };
  });
}

module.exports = {
  GOAL_SPACE_MAX_MEMBERS,
  // Exported so the client<->server parity test can reach it. It was
  // module-private, which is why mutating it left the whole suite green:
  // nothing pinned it AND nothing outside this file could see it.
  GOAL_SPACE_TEXT_MAX,
  GOAL_SPACE_TYPES,
  INVITE_CODE_TTL_DAYS,
  INVITE_CODE_TTL_MS,
  GoalSpaceError,
  assertNoBlockedPair,
  callerIdentity,
  inviteCodeExpiresAt,
  createGoalSpace,
  joinGoalSpace,
  renewGoalSpaceInviteCode,
  heirOrder,
  takeWeeksOff,
  leaveGoalSpace,
  removeGoalSpaceMember,
  renameGoalSpace,
};
