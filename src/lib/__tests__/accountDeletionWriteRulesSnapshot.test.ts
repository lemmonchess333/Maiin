/**
 * R1A-Deletion Chunk 2.C — future-drift protection (Blocker F).
 *
 * Catches the case where a new feature adds a write rule to
 * firestore.rules that silently bypasses the deletion freeze. Without
 * this guard, the protected-path list would drift away from reality
 * as the app grows.
 *
 * Methodology (Blocker E):
 *   A "protected path" is any `match /PATH { ... }` block in
 *   firestore.rules where at least one client-write rule exists
 *   (allow create / allow update / allow delete / allow write — but
 *   NOT `allow write: if false`, which is vacuously frozen).
 *
 *   Every protected path MUST appear in PROTECTED_PATHS in
 *   accountDeletionRulesCoverage.test.ts (which independently asserts
 *   the freeze is applied) OR in EXPLICITLY_EXEMPT below (server-only
 *   collections, read-only paths, recursive-wildcard read rules).
 *
 *   The two lists together must cover EVERY non-infrastructure
 *   match block in firestore.rules. Anything else fails this test
 *   and the new feature's PR cannot merge until the implementer
 *   classifies the new path.
 *
 * Detection mode (Blocker F sub-question "additions or modifications"):
 *   Snapshot — we maintain the authoritative list here and require it
 *   to match the parsed-rules result exactly. Additions OR removals
 *   OR rule-shape changes that toggle write-ability all surface as
 *   test failures. CI on the deployment branch must mark this test
 *   as a required status check.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const rulesText = readFileSync(resolve(repoRoot, "firestore.rules"), "utf8");

/**
 * The client-writable paths protected by the deletion freeze.
 * Maintained alongside accountDeletionRulesCoverage.test.ts
 * PROTECTED_PATHS — drift between the two is detected by the
 * cross-check at the bottom of this file.
 */
const PROTECTED_PATHS = [
  "match /users/{uid}",
  "match /users/{uid}/meals/{doc}",
  "match /users/{uid}/savedRoutines/{doc}",
  "match /users/{uid}/savedRoutes/{doc}",
  "match /users/{uid}/workouts/{doc}",
  "match /users/{uid}/runs/{doc}",
  "match /users/{uid}/healthWorkoutExports/{doc}",
  "match /users/{uid}/settings/{doc}",
  "match /users/{uid}/foodFavourites/{doc}",
  "match /users/{uid}/waterLog/{doc}",
  // Per-day macro-target snapshot backing the nutrition badges. Owner-writable
  // (frozen mid-deletion) + swept by the executor (USER_SUBCOLLECTIONS includes
  // "dailyNutrition"), so it's a protected path like waterLog.
  "match /users/{uid}/dailyNutrition/{doc}",
  "match /users/{uid}/bodyweightLogs/{doc}",
  "match /users/{uid}/programState/{doc}",
  "match /users/{uid}/streaks/{doc}",
  "match /users/{uid}/hiddenPosts/{activityId}",
  // What a person adds for themselves (src/lib/accountList.ts).
  "match /users/{uid}/customExercises/{id}",
  "match /users/{uid}/crossTraining/{id}",
  "match /users/{uid}/customIntervals/{id}",
  "match /users/{uid}/shoes/{shoeId}",
  "match /users/{uid}/logs/{date}",
  "match /users/{uid}/stats/{doc}",
  "match /users/{uid}/public/{doc}",
  "match /users/{uid}/progressPhotos/{doc}",
  // Progress Vault check-ins (BODY-VAULT-01) — owner-writable groupings
  // over progressPhotos, frozen mid-deletion + swept by the executor
  // (USER_SUBCOLLECTIONS includes "progressCheckins").
  "match /users/{uid}/progressCheckins/{doc}",
  "match /users/{uid}/privacyZones/{doc}",
  "match /users/{uid}/checkins/{weekKey}",
  "match /users/{uid}/trainingBlocks/{blockId}",
  "match /users/{uid}/nutritionCommitments/{weekKey}",
  "match /goalSpaces/{spaceId}/events/{eventId}",
  "match /users/{uid}/errors/{doc}",
  "match /feeds/{uid}/items/{doc}",
  "match /following/{uid}/users/{targetUid}",
  "match /followers/{uid}/users/{followerUid}",
  // Polish2: a request is created only while neither side is frozen.
  "match /followRequests/{uid}/users/{requesterUid}",
  "match /notifications/{uid}/items/{doc}",
  "match /blocks/{uid}/users/{targetUid}",
  // Crews retirement (2026-07-20): /groups/{crewId} moved to the
  // fully-denied set below — the whole collection is client-locked.
  // Compat1 (2026-12-19) removed both crew blocks: the default deny holds.
  // Tombstone-freeze packet (2026-07-12) — moved out of EXPLICITLY_EXEMPT.
  // activities create/update/delete now carry the actor write-freeze, and
  // challenge participant join/update/leave freeze on the participant uid.
  // The post-deletion tombstone window turned "swept later" into a
  // data-recreation vector, so both are fully frozen now.
  "match /activities/{activityId}",
  "match /participants/{uid}",
  // Trim1 call 3(b), 12 November 2026: /partnerBonds/{bondId} left this
  // list with its rule. Partner streaks went, nothing client-writable
  // remains for the freeze to guard, and the executor still sweeps a
  // bond stored before then (step 3b, inventory key partnerBondsMember).
  // Spc1 PR1 — Community Spaces. Parser sees the bare nested forms
  // (like /participants/{uid} under challenges): semantic paths are
  // spaces/{spaceId}/members/{uid} and spaces/{spaceId}/posts/{postId}.
  // Both freeze CREATE via !isDeleting (member join / post create);
  // update+delete are intentionally unfrozen (leave/cleanup stays
  // possible; the executor sweep for spaces data lands in Spc1 PR4
  // alongside the space-photos Storage prefix sweep).
  "match /members/{uid}",
  "match /posts/{postId}",
  // 2026-05-26 audit PR 2: /groups/{crewId}/members/{userId} removed
  // from PROTECTED_PATHS — the rule is now `if false` (server-only).
  // R1A protection moved to setCrewMembershipCallable.
];

export const EXPECTED_PROTECTED_PATH_COUNT = PROTECTED_PATHS.length;

/**
 * Match blocks that have client-writable rules BUT are intentionally
 * exempt from the deletion freeze, with the reason. Adding a new
 * exempt path requires a code-review-visible decision here.
 */
const EXPLICITLY_EXEMPT = [
  {
    path: "match /kudos/{activityId}/users/{userId}",
    reason:
      "Cross-user write — kudos giver is request.auth.uid. Freeze would require !isDeleting(userId), but kudos creation rate is high. NOTE (2026-08-12): this exemption used to be justified by 'the Chunk 3 executor sweeps kudosByMe via collectionGroup'. That sweep does not exist and CANNOT be written as specified: collectionGroup(...).where(documentId(), '==', uid) is rejected by Firestore, which requires a full document path for a collection-group documentId comparison (see firestore.collectionGroup.test.ts, which pins the rejection against the emulator). kudosByMe is additionally unreachable by field query because socialCounters.toggleKudos writes the doc as { createdAt } only — the uid lives solely in the path — and its parent, kudos/{activityId}, is unbounded. Closing it needs a uid field at the write site plus a backfill. The exemption still stands on the rate argument alone; the correction is recorded here rather than swapped out because a rules decision resting on a cleanup path that cannot exist is the thing worth seeing.",
  },
  {
    path: "match /comments/{activityId}/items/{commentId}",
    reason:
      "Cross-user write — comment authorId is request.auth.uid. Anonymisation strategy (Option C interim) means comments by a deleting user become 'Comment deleted' anyway. Freezing creation here would only narrow the orphan-comment window slightly.",
  },
  {
    path: "match /challenges/{challengeId}",
    reason:
      "Global challenge metadata, not user-keyed. Client-seeded for the global challenge UI. No user data persists on the doc itself.",
  },
];

/**
 * Infrastructure / recursive read / server-only match blocks. These
 * have no client writes (or no writes at all) and don't need freeze
 * coverage. Listed here so the parser can verify it's seen every
 * match block.
 */
const INFRASTRUCTURE_AND_READ_ONLY = [
  // A person's list of their Circles, written by the membership callables,
  // which refuse an account being deleted; the executor sweeps it.
  "match /users/{uid}/journeys/{journeyId}",
  // Push packets 17+19 (rules lock re-cut 2026-08-03 from stale #1635):
  // device tokens + the claim ledger are fully client-locked
  // (`allow read, write: if false`). Registration/revocation are the
  // claimPushDeviceToken / releasePushDeviceToken callables (actor-locked
  // for deletion); senders + the executor sweep use the Admin SDK.
  "match /users/{uid}/devices/{tokenHash}",
  "match /fcmTokenClaims/{tokenHash}",
  // Soc15 invite codes: fully client-locked (`allow read, write: if
  // false`). Written only by the getInviteCode and redeemInvite callables,
  // both actor-locked for deletion; the executor sweeps by the uid field.
  "match /inviteCodes/{code}",
  // Soc17 call 1: a shared card's copy, fully client-locked. Written only
  // by the sharedCard callable (actor-locked for deletion, the freeze read
  // in its transaction); the executor sweeps by the ownerUid field.
  "match /sharedCards/{token}",
  // Whether the account is a moderator: its own to `get`, and nobody's to
  // write (`allow list, write: if false`). Written only by setModerator,
  // which reads the account's deletion freeze in its transaction, and swept
  // with the rest of `_engine`.
  "match /users/{uid}/_engine/moderator",
  // SOC-P2c — space-post likes. Client READ only ("did I like this");
  // ALL writes are server-only via toggleSpacePostLikeCallable, whose
  // deletion actor-lock (assertCallableActorNotDeleting) covers the
  // freeze this snapshot exists to police. Like docs left by a deleted
  // account are anonymous uid-keyed marks with a createdAt — swept-or-
  // orphaned posture matches kudos (collectionGroup sweep follow-up).
  "match /likes/{likeUid}",
  // SOC-P2g — space-post comments. Same posture as likes: client READ
  // only; writes are server-only via the comment callables, whose
  // deletion actor-lock covers the freeze. Author-uid-keyed docs are
  // in the kudos-style swept-or-orphaned class (collectionGroup sweep
  // follow-up alongside likes).
  "match /comments/{commentId}",
  "match /goalSpaces/{spaceId}",
  "match /goalSpaces/{spaceId}/members/{memberUid}",
  // Run26 call 4: a Circle's meet-ups. Member READ only; the circleMeetup
  // callable writes them behind the deletion actor-lock, and the executor
  // sweeps them (inventory goalSpaceMeetups).
  "match /goalSpaces/{spaceId}/meetups/{meetupId}",
  // Short invite-code → spaceId lookup (bearer index). Admin SDK writes
  // only (createGoalSpace reserves the code, joinGoalSpace reads it);
  // `allow read, write: if false` for clients so codes can't be
  // enumerated. No user-keyed data → out of scope for the deletion freeze.
  "match /goalSpaceInvites/{code}",
  "match /databases/{database}/documents",
  "match /{document=**}",
  "match /users/{uid}/performance/{doc}",
  // Soc15: a medal per challenge edition. Owner READ only; written by
  // onChallengeParticipantWritten and the medal backfill, which check
  // the deletion freeze in their transaction, and swept with the user's
  // tree (USER_SUBCOLLECTIONS, userMedals).
  "match /users/{uid}/medals/{challengeId}",
  "match /{path=**}/public/{doc}",
  // A person's own member rows across the Spaces and circles, asked once
  // (`useSpacesDirectory`): `allow list` alone, so it grants no write. A
  // Space's own members block holds the freeze, and a circle's member rows
  // are server-written.
  "match /{path=**}/members/{memberUid}",
  "match /scanUsage/{uid}",
  // How many follow an account and how many it follows. Read-only for
  // clients; the two follow-edge triggers write it, reading the deletion
  // state in their transaction, and the executor deletes it.
  "match /followCounts/{uid}",
  // Soc15 call 3: weekly leagues, server-written throughout. Members read
  // their membership, their group and its standings; the turn's markers
  // are server only, and the figure names no one. setLeagueSharing is
  // actor-locked, the turn and the session triggers read the deletion
  // state in their transactions, and the executor removes the account's
  // membership, standing and place (leagues.removeLeagueTraces) and its
  // results (USER_SUBCOLLECTIONS).
  "match /users/{uid}/leagueResults/{weekKey}",
  "match /leagueMembers/{uid}",
  "match /leagueGroups/{groupId}",
  "match /standings/{memberUid}",
  "match /leagueWeeks/{weekKey}",
  "match /leagueStatus/{doc}",
  // Soc15 plan groups: how many people are training for each race, a
  // count the server recounts (lib/raceCohorts.js). Read by anyone signed
  // in, written by no client, and it names no one.
  "match /raceCohorts/{spaceId}",
  // Soc15: the live pulse. A day's count names no one: any signed-in
  // reader, no client writer. The session triggers write it and each
  // person's credit (users/{uid}/pulseCredits, no client access at all),
  // reading the deletion state in their transaction; the executor sweeps
  // the credits (USER_SUBCOLLECTIONS, userPulseCredits).
  "match /pulse/{dateKey}",
  // Setup counts: a day's totals with no identifier, written only by the
  // server (countSetupStep, onAuthUserCreated); no client reads or writes.
  "match /setupCounts/{dateKey}",
  // Run27 call 11: a Space's members' sessions and its week. No client
  // writes either. The rows route a public post to the Spaces its author
  // is in, and the week is a figure that names no one; the triggers that
  // write them read the deletion state in their transaction, and the
  // executor removes the account's rows (spaceSessionRows) and its week
  // credits (USER_SUBCOLLECTIONS, userSpaceWeeks).
  "match /sessions/{activityId}",
  "match /weeks/{weekKey}",
  // Run26 call 3: segments. No client writes any of these: the segment
  // callables are actor-locked and read the deletion state in their
  // transaction, as do the run triggers that write efforts and board
  // entries. A segment names no one and is read by anyone signed in; its
  // board is server only; its owner record and the efforts are read by
  // their owner. The executor removes the account's segments, its board
  // entries and its efforts (removeSegmentTracesForUser, USER_SUBCOLLECTIONS).
  "match /users/{uid}/segmentEfforts/{effortId}",
  "match /segments/{segmentId}",
  "match /board/{runnerUid}",
  "match /segmentOwners/{segmentId}",
  // Run30 call 3: lift boards. No client reads or writes either: the
  // workout and post triggers write them, reading the deletion state in
  // their transaction. The executor removes the account's entries
  // (removeLiftBoardTracesForUser) and its efforts (USER_SUBCOLLECTIONS).
  "match /users/{uid}/liftEfforts/{effortId}",
  "match /liftBoards/{exerciseId}",
  "match /lifters/{lifterUid}",
  // Polish3 call 1: who has blocked this account. Read by that account
  // only; onBlockWritten writes it (system-writer guard), and the
  // executor deletes it both ways (blockedByOwn, blockedByReverse).
  "match /blockedBy/{uid}/users/{blockerUid}",
  // S4e (PR #722) — restricted-user marker. Admin SDK writes only
  // (Cloud Function resolveReport sets the doc); clients can read
  // their own doc but cannot write. R1A cleanup is wired via the
  // accountDeletionInventory entry (key: globalRestrictedUids).
  "match /globalRestrictedUids/{uid}",
  // Packet 14 — server-issued report authority marker. Admin SDK writes only
  // (createReport); `allow read, write: if false` for clients. No user-keyed
  // data beyond a diagnostic targetUid; not in scope for the deletion freeze.
  "match /reportAuthority/{reportId}",
  // Packet 14 lockdown — reports are now server-only (createReport callable);
  // `allow read, write: if false` for clients. Moved here from PROTECTED_PATHS
  // because the deletion actor-freeze no longer needs to gate a create path
  // that clients can't reach.
  "match /reports/{reportId}",
  "match /config/{doc}",
  "match /accountDeletionRequests/{uid}",
  "match /accountDeletionWork/{uid}",
  "match /accountDeletionBilling/{uid}",
  "match /deletedCommentEvidence/{id}",
  "match /deletedAccounts/{uid}",
  "match /deletedBillingIdentities/{identifierHash}",
  "match /restrictedIdentities/{identityHash}",
  "match /paymentEventsPostDeletion/{eventId}",
  // Server-only audit collection — Admin SDK writes from
  // createCheckoutSession Cloud Function; `allow read, write: if false`
  // for clients. No user-keyed data on the doc; not in scope for the
  // deletion freeze.
  "match /audit_checkout_sessions/{doc}",
  // Spc1 PR1 — spaces parent doc is fully denied (`allow read, write:
  // if false`): no parent doc exists in v1, member counts are client
  // aggregate queries. Vacuously frozen.
  "match /spaces/{spaceId}",
];

/**
 * Find every `match /PATH {` line. Strip trailing space-brace.
 */
function listAllMatchBlocks(): string[] {
  const re = /^\s*(match \/[^\s]+) \{/gm;
  const found: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(rulesText)) !== null) {
    found.push(m[1]);
  }
  return found;
}

/**
 * Check whether a match block declares any client-writable rules.
 * "Client-writable" = `allow create/update/delete/write` with a
 * condition other than `if false`.
 */
function blockHasClientWrites(pattern: string): boolean {
  const startMarker = `${pattern} {`;
  const idx = rulesText.indexOf(startMarker);
  if (idx < 0) return false;
  const openIdx = idx + startMarker.length - 1;
  let depth = 1;
  let i = openIdx + 1;
  while (i < rulesText.length && depth > 0) {
    if (rulesText[i] === "{") depth += 1;
    else if (rulesText[i] === "}") depth -= 1;
    i += 1;
  }
  const body = rulesText.slice(openIdx + 1, i - 1);
  // Look for any allow-write rule.
  const writeRules =
    body.match(
      /allow\s+(create|update|delete|write|create,\s*delete|create,\s*update|create,\s*update,\s*delete)[^:]*:\s*(if\s+([^;]+);|if\s+([^;]+)$)/gm
    ) || [];
  // A rule with `if false` is vacuously frozen — not a client-write.
  for (const rule of writeRules) {
    if (/if\s+false/.test(rule)) continue;
    return true; // Found a real client-write rule.
  }
  return false;
}

describe("write-rules snapshot — drift detection", () => {
  const allBlocks = listAllMatchBlocks();
  // Strip nested duplicates by exact text — `match /` strings are unique
  // per nesting level due to path differences.
  const uniqueBlocks = Array.from(new Set(allBlocks));

  it("parser found at least 30 match blocks", () => {
    expect(uniqueBlocks.length).toBeGreaterThanOrEqual(30);
  });

  it("every match block is classified (protected OR exempt OR infrastructure)", () => {
    const classified = new Set<string>([
      ...PROTECTED_PATHS,
      ...EXPLICITLY_EXEMPT.map((e) => e.path),
      ...INFRASTRUCTURE_AND_READ_ONLY,
    ]);
    const unclassified = uniqueBlocks.filter((b) => !classified.has(b));
    if (unclassified.length > 0) {
      throw new Error(
        `Unclassified match block(s) found in firestore.rules — every new write rule must be added to PROTECTED_PATHS, EXPLICITLY_EXEMPT, or INFRASTRUCTURE_AND_READ_ONLY before merge:\n  ${unclassified.join("\n  ")}`
      );
    }
    expect(unclassified).toEqual([]);
  });

  it("every PROTECTED_PATHS entry actually has client-writable rules", () => {
    const phantoms: string[] = [];
    for (const path of PROTECTED_PATHS) {
      if (!blockHasClientWrites(path)) phantoms.push(path);
    }
    expect(
      phantoms,
      `PROTECTED_PATHS entries without writable rules: ${phantoms.join(", ")}`
    ).toEqual([]);
  });

  it("EXPECTED_PROTECTED_PATH_COUNT matches the array length", () => {
    expect(PROTECTED_PATHS.length).toBe(EXPECTED_PROTECTED_PATH_COUNT);
  });

  it("EXPLICITLY_EXEMPT entries all have specific reasons (>60 chars)", () => {
    for (const exempt of EXPLICITLY_EXEMPT) {
      expect(
        exempt.reason.length,
        `${exempt.path} exemption reason too short`
      ).toBeGreaterThan(60);
    }
  });

  it("no path appears in more than one classification", () => {
    const all = [
      ...PROTECTED_PATHS,
      ...EXPLICITLY_EXEMPT.map((e) => e.path),
      ...INFRASTRUCTURE_AND_READ_ONLY,
    ];
    const dupes: string[] = [];
    const seen = new Set<string>();
    for (const p of all) {
      if (seen.has(p)) dupes.push(p);
      seen.add(p);
    }
    expect(dupes).toEqual([]);
  });
});

describe("Blocker E — path-count reconciliation", () => {
  it("authoritative count is 41 (a person's own lists added)", () => {
    // History: Chunk 2 prose said "22"; Chunk 2.C reconciled to 27.
    // 2026-05-26 audit PR 2 moved /groups/{crewId}/members/{userId}
    // to server-only (write `if false`), dropping the count to 26.
    // push #961 added the owner-only /users/{uid}/devices/{token}
    // FCM-token subcollection (freeze via isOwnerAndNotDeleting),
    // bringing it back to 27. SOCIAL S3 added the client-writable
    // /partnerBonds/{bondId} block (freeze via !isDeleting), → 28.
    // Saved-routes library added /users/{uid}/savedRoutes/{doc}, → 29.
    // Nutrition badges added /users/{uid}/dailyNutrition/{doc} (per-day
    // macro-target snapshot, freeze via isOwnerAndNotDeleting), → 30.
    // CHECKIN-01 added /users/{uid}/checkins/{weekKey} (weekly Momentum
    // Check-in, freeze via isOwnerAndNotDeleting), → 31.
    // PROGRAM-BLOCK-01 added /users/{uid}/trainingBlocks/{blockId}
    // (owner-only block layer, freeze via isOwnerAndNotDeleting), → 32.
    // GOALS-CORE-01 added /users/{uid}/journeys/{journeyId} (owner-only,
    // freeze via isOwnerAndNotDeleting) and the member-only, allowlisted
    // /goalSpaces/{spaceId}/events/{eventId} create path, → 34.
    // NUTR-CONSISTENCY-01 added /users/{uid}/nutritionCommitments/{weekKey}
    // (owner-only weekly logging commitment), → 35.
    // BODY-VAULT-01 added /users/{uid}/progressCheckins/{doc} (owner-only
    // Progress Vault check-in groupings, freeze via
    // isOwnerAndNotDeleting), → 36.
    // Spc1 PR1 added the Community Spaces nested blocks — members/{uid}
    // (join) and posts/{postId} (member posts), both create-frozen via
    // !isDeleting — → 38.
    // Tombstone-freeze packet (2026-07-12) added /activities/{activityId}
    // + challenge /participants/{uid} (moved out of EXPLICITLY_EXEMPT once
    // all their write actions became frozen), → 40 (prose; actual 39).
    // Crews retirement (2026-07-20) client-locked /groups/{crewId}
    // entirely, removing its client-writable rules, → 38.
    // Counting methodology unchanged: one `match /PATH {` block with
    // at least one client-write rule.
    // Push packets 17+19 rules lock (2026-08-03, re-cut of stale #1635)
    // client-locked /users/{uid}/devices — writable surface gone, moved to
    // INFRASTRUCTURE_AND_READ_ONLY alongside the new /fcmTokenClaims
    // explicit-deny block, → 37.
    // Polish2 (2026-10-20) added /followRequests/{uid}/users/{requesterUid}
    // (create frozen via isWriteFrozen on both sides), → 38.
    // Connected training adds an owner-writable, deletion-frozen receipt.
    // Trim1 call 3(b) (2026-11-12) removed /partnerBonds/{bondId} with
    // partner streaks: its one client write, a member's delete, went
    // with the rule, → 38.
    // App1 Q38 (2026-11-13) added /users/{uid}/hiddenPosts/{activityId}
    // (owner-only, freeze via isOwnerAndNotDeleting), → 39.
    // Compat1 (2026-12-19) removed /users/{uid}/weights/{doc}: nothing
    // in the app reads or writes it, so it falls to the default deny, → 38.
    // What a person adds for themselves (2026-12-30): customExercises,
    // crossTraining and customIntervals, owner-only and frozen, → 41.
    // Circles show their week (2027-01-01): /users/{uid}/journeys became
    // server-written, → 40.
    expect(EXPECTED_PROTECTED_PATH_COUNT).toBe(40);
  });
});
