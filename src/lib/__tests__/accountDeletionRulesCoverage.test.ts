/**
 * R1A-Deletion Chunk 2.B — static rules coverage meta-test.
 *
 * Spec Blocker 4: a future refactor could remove isDeleting() from one
 * protected path and the representative-path emulator test
 * (users/{uid}/meals) would still pass. This static parser asserts
 * every protected match block has the freeze applied on writes.
 *
 * Coverage matrix is encoded as PROTECTED_PATHS below — adding a new
 * user-owned write path requires adding a matching entry here OR
 * explicitly tagging the match block with the comment marker
 * `// @r1a-no-freeze: <reason>` (escape hatch for legitimately
 * exempt rules).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const rulesText = readFileSync(resolve(repoRoot, "firestore.rules"), "utf8");

/**
 * Each entry describes a protected write path:
 *   pathPattern: the literal match path as it appears in firestore.rules
 *   side: which uid(s) the freeze must check
 *     'owner'      = isDeleting(uid) on the path's owner segment
 *     'actor'      = isDeleting(request.auth.uid)
 *     'both'       = freeze checks both sides (e.g. follow create checks
 *                    follower AND followee)
 *     'cross-user-target' = freeze checks the target side as well
 */
interface ProtectedPath {
  pathPattern: string;
  sides: Array<"owner" | "actor" | "target" | "writer">;
  notes?: string;
}

const PROTECTED_PATHS: ProtectedPath[] = [
  // ── User-owned subcollections (write-frozen via isOwnerAndNotDeleting) ──
  {
    pathPattern: "match /users/{uid}",
    sides: ["owner"],
    notes:
      "root user doc create/update only — delete is intentionally not frozen so deleteMyAccount remains accessible",
  },
  { pathPattern: "match /users/{uid}/meals/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/savedRoutines/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/savedRoutes/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/workouts/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/runs/{doc}", sides: ["owner"] },
  {
    pathPattern: "match /users/{uid}/healthWorkoutExports/{doc}",
    sides: ["owner"],
  },
  { pathPattern: "match /users/{uid}/settings/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/foodFavourites/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/waterLog/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/bodyweightLogs/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/programState/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/streaks/{doc}", sides: ["owner"] },
  // The posts a person hid from their feed (App1 Q38).
  {
    pathPattern: "match /users/{uid}/hiddenPosts/{activityId}",
    sides: ["owner"],
  },
  // Push packets 17+19 (rules lock re-cut 2026-08-03 from stale #1635):
  // /users/{uid}/devices/{tokenHash} is now fully client-locked
  // (`allow read, write: if false`) — registration/revocation go through
  // the claimPushDeviceToken / releasePushDeviceToken callables, whose
  // actor-lock covers the deletion freeze this list polices. No
  // client-writable rule remains, so it leaves PROTECTED_PATHS (the
  // crews-retirement precedent). The executor's devices sweep is Admin
  // SDK and unaffected.
  // What a person adds for themselves (src/lib/accountList.ts).
  { pathPattern: "match /users/{uid}/customExercises/{id}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/crossTraining/{id}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/customIntervals/{id}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/shoes/{shoeId}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/logs/{date}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/stats/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/public/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/progressPhotos/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/privacyZones/{doc}", sides: ["owner"] },
  { pathPattern: "match /users/{uid}/errors/{doc}", sides: ["owner"] },
  // ── Cross-user paths ──
  // 2026-05-26 audit PR 3 (finding #3) — feed-item create is now
  // server-only via the onActivityCreated trigger; the writer-side
  // freeze moved into the trigger as
  // `accountDeletionLocks.shouldSystemWriteProceed(authorId)` plus a
  // compensating delete (matches onWorkoutCreated pattern). Only the
  // owner-side freeze on delete remains client-visible.
  {
    pathPattern: "match /feeds/{uid}/items/{doc}",
    sides: ["owner"],
    notes:
      "delete is owner-only with freeze; create is server-only (R1A guard in onActivityCreated trigger)",
  },
  {
    pathPattern: "match /following/{uid}/users/{targetUid}",
    sides: ["owner", "target"],
    notes: "create/delete requires !isDeleting on follower AND followee",
  },
  {
    pathPattern: "match /followers/{uid}/users/{followerUid}",
    sides: ["owner", "writer"],
    notes: "create/delete requires !isDeleting on recipient AND follower",
  },
  // 2026-05-26 audit PR 3 (finding #6) — notification create is now
  // server-only via `toggleKudosCallable` + `addCommentCallable`,
  // which fold in the notification write via
  // `socialFanout.createNotification`. Writer-side freeze lives in
  // the parent callables (they already apply
  // `assertCallableActorNotDeleting`). Only the owner-side freeze on
  // delete remains client-visible.
  {
    pathPattern: "match /notifications/{uid}/items/{doc}",
    sides: ["owner"],
    notes:
      "delete is owner-only with freeze; create is server-only (R1A guards in kudos/comment callables)",
  },
  {
    pathPattern: "match /blocks/{uid}/users/{targetUid}",
    sides: ["owner"],
    notes: "target is NOT checked — blocking a deleting user is allowed",
  },
  // Packet 14 lockdown — /reports is now server-only (createReport callable);
  // clients can't write it, so there is no actor-freeze surface to cover here.
  {
    // Tombstone-freeze packet (2026-07-12) — activities create/update/delete
    // now carry the full write-freeze. Previously EXPLICITLY_EXEMPT (a
    // deleting user could create activities mid-deletion, swept later);
    // the tombstone window made that a data-recreation vector after
    // completion, so all three actions are frozen on the actor.
    pathPattern: "match /activities/{activityId}",
    sides: ["actor"],
    notes: "create/update/delete frozen via !isWriteFrozen(request.auth.uid)",
  },
  {
    // Tombstone-freeze packet — challenge participant join/update/leave now
    // frozen. Parser sees the bare nested form `match /participants/{uid}`
    // (nested under challenges/{challengeId}). uid == auth uid.
    pathPattern: "match /participants/{uid}",
    sides: ["actor"],
    notes: "join/update/leave frozen via !isWriteFrozen(uid)",
  },
  // Crews retirement (2026-07-20): /groups/{crewId} is now fully
  // client-locked (`allow read, write: if false`) — no client-writable
  // rule remains for R1A to guard, so it leaves PROTECTED_PATHS. The
  // executor's crewMemberships collectionGroup sweep is unaffected
  // (Admin SDK).
  // Trim1 call 3(b), 12 November 2026: /partnerBonds/{bondId} left this
  // list with its rule. Partner streaks went, so no client write to a
  // bond remains to freeze; the executor still sweeps a stored bond.
  {
    // Spc1 PR1 — Community Spaces membership (nested block; semantic
    // path spaces/{spaceId}/members/{uid}). CREATE (join) freezes the
    // actor via !isDeleting(uid) where the path uid == auth uid.
    // DELETE (leave) is intentionally unfrozen — leaving a space is
    // cleanup, and the Spc1 PR4 executor slice sweeps memberships.
    pathPattern: "match /members/{uid}",
    sides: ["actor"],
    notes: "join create-frozen; leave unfrozen; executor sweep in Spc1 PR4",
  },
  {
    // Spc1 PR1 — Community Spaces posts (nested block; semantic path
    // spaces/{spaceId}/posts/{postId}). CREATE freezes the author via
    // !isDeleting(request.auth.uid). Author edit/delete unfrozen
    // (author cleanup stays possible mid-deletion window); executor
    // sweep of authored posts lands in Spc1 PR4.
    pathPattern: "match /posts/{postId}",
    sides: ["actor"],
    notes:
      "post create-frozen; edits/deletes unfrozen; executor sweep in Spc1 PR4",
  },
  // 2026-05-26 audit PR 2: /groups/{crewId}/members/{userId} is now
  // server-only (write `if false`). R1A protection moved to the CF
  // (`setCrewMembershipCallable` in functions/index.js) which checks
  // `accountDeletionLocks.shouldSystemWriteProceed` before any write.
  // Excluded from PROTECTED_PATHS because there's no client-writable
  // rule for R1A to guard at the rule layer.
];

/**
 * Extract the content between `match /PATH {` and its matching `}` for
 * a given path pattern. Brace-balanced parser — handles nested matches.
 *
 * Important: the start marker is `pattern + " {"` (literal space-brace),
 * NOT just the next `{`. Without the space-brace anchor, a path that
 * itself contains `{seg}` placeholders (like
 * `match /users/{uid}/meals/{doc}`) would pick up the FIRST `{` after
 * the indexOf — which is the `{` inside the path segment, not the
 * opening brace of the match block.
 */
function extractMatchBlock(pattern: string): string | null {
  const startMarker = `${pattern} {`;
  const idx = rulesText.indexOf(startMarker);
  if (idx < 0) return null;
  // The opening `{` is the last char of startMarker.
  const openIdx = idx + startMarker.length - 1;
  // Walk forward, balancing braces.
  let depth = 1;
  let i = openIdx + 1;
  while (i < rulesText.length && depth > 0) {
    if (rulesText[i] === "{") depth += 1;
    else if (rulesText[i] === "}") depth -= 1;
    i += 1;
  }
  return rulesText.slice(openIdx + 1, i - 1);
}

describe("static rules coverage — every protected path has the write-freeze", () => {
  for (const p of PROTECTED_PATHS) {
    it(`${p.pathPattern} carries the freeze on writes (sides: ${p.sides.join(", ")})`, () => {
      const block = extractMatchBlock(p.pathPattern);
      expect(
        block,
        `match block not found for ${p.pathPattern}`
      ).not.toBeNull();
      const allowedExempt = block!.includes("@r1a-no-freeze:");
      // The freeze appears as either `isOwnerAndNotDeleting(...)` (combined
      // form) or as `!isWriteFrozen(...)` (multi-side / explicit form).
      // Either one counts as protection on at least one side.
      // (Tombstone-freeze packet 2026-07-12: `!isDeleting` → `!isWriteFrozen`
      // everywhere — the freeze now covers active deletion AND the
      // post-deletion tombstone window.)
      const hasOwnerCombinedForm = /isOwnerAndNotDeleting\s*\(/.test(block!);
      const hasExplicitWriteFreeze = /!\s*isWriteFrozen\s*\(/.test(block!);
      const hasAnyFreeze = hasOwnerCombinedForm || hasExplicitWriteFreeze;
      if (!allowedExempt) {
        expect(
          hasAnyFreeze,
          `${p.pathPattern} write rule must call isOwnerAndNotDeleting(...) or !isWriteFrozen(...) — found neither`
        ).toBe(true);
      }
    });

    // Per-clause strengthening (tombstone-freeze packet): a freeze on ONE
    // action (e.g. create) must not let an UNFROZEN update/delete slip
    // through. Every client-writable allow clause in a protected block —
    // not merely the block as a whole — must carry a freeze token.
    it(`${p.pathPattern} freezes EVERY client-writable allow clause`, () => {
      const block = extractMatchBlock(p.pathPattern);
      expect(block).not.toBeNull();
      if (block!.includes("@r1a-no-freeze:")) return;
      // Split into `allow ... ;` statements. Each statement's action list
      // is the words between `allow` and `:`.
      const clauseRe = /allow\s+([a-z,\s]+?):\s*if\s+([^;]+);/g;
      let m: RegExpExecArray | null;
      const offenders: string[] = [];
      while ((m = clauseRe.exec(block!)) !== null) {
        const actions = m[1]
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean);
        const body = m[2];
        const isWriteClause = actions.some((a) =>
          ["create", "update", "delete", "write"].includes(a)
        );
        if (!isWriteClause) continue; // read-only clause — no freeze needed
        if (/^\s*false\s*$/.test(body)) continue; // vacuously frozen
        const hasFreeze =
          /!\s*isWriteFrozen\s*\(/.test(body) ||
          /isOwnerAndNotDeleting\s*\(/.test(body);
        if (!hasFreeze) offenders.push(`allow ${m[1].trim()}`);
      }
      expect(
        offenders,
        `${p.pathPattern} has client-writable clause(s) with no freeze: ${offenders.join("; ")}`
      ).toEqual([]);
    });

    if (p.sides.includes("writer") || p.sides.includes("target")) {
      it(`${p.pathPattern} checks the cross-user side as well (${p.sides.join(", ")})`, () => {
        const block = extractMatchBlock(p.pathPattern);
        expect(block).not.toBeNull();
        // Count both forms of freeze-application:
        //   - `isOwnerAndNotDeleting(...)` covers the OWNER side only
        //     (combined owner-check + deletion-check).
        //   - `!isDeleting(...)` covers whichever uid is passed
        //     explicitly (target, writer, recipient, etc.).
        // For a 2-side rule the total of these forms must be >= 2.
        const explicitWriteFreeze = (
          block!.match(/!\s*isWriteFrozen\s*\(/g) || []
        ).length;
        const ownerCombined = (
          block!.match(/isOwnerAndNotDeleting\s*\(/g) || []
        ).length;
        const totalFreezeApplications = explicitWriteFreeze + ownerCombined;
        expect(
          totalFreezeApplications,
          `${p.pathPattern} must apply freeze for each declared side (${p.sides.join(", ")}); found ${explicitWriteFreeze} explicit !isWriteFrozen + ${ownerCombined} isOwnerAndNotDeleting = ${totalFreezeApplications}`
        ).toBeGreaterThanOrEqual(p.sides.length);
      });
    }
  }

  it("operational collections (accountDeletionRequests, deletedAccounts, deletedBillingIdentities, paymentEventsPostDeletion) are present in rules", () => {
    expect(rulesText).toMatch(/match \/accountDeletionRequests\/\{uid\}/);
    expect(rulesText).toMatch(/match \/deletedAccounts\/\{uid\}/);
    expect(rulesText).toMatch(/match \/deletedBillingIdentities\//);
    expect(rulesText).toMatch(/match \/paymentEventsPostDeletion\//);
  });

  it("accountDeletionRequests allows owner read only — no client write", () => {
    const block = extractMatchBlock("match /accountDeletionRequests/{uid}");
    expect(block).not.toBeNull();
    expect(block).toMatch(/allow read:\s*if\s+isOwner/);
    expect(block).toMatch(/allow write:\s*if\s+false/);
  });

  it("deletedAccounts blocks all client read/write", () => {
    const block = extractMatchBlock("match /deletedAccounts/{uid}");
    expect(block).not.toBeNull();
    expect(block).toMatch(/allow read,\s*write:\s*if\s+false/);
  });

  it("PROTECTED_PATHS list matches the canonical count (33 paths)", () => {
    // Was 27 pre-PR-2; /groups/{crewId}/members/{userId} moved to
    // server-only (→26); push #961 added /users/{uid}/devices/{token} (→27);
    // SOCIAL S3 added /partnerBonds/{bondId} (→28); saved-routes library
    // added /users/{uid}/savedRoutes/{doc} (→29); Spc1 added the spaces
    // members + posts nested blocks (→31); tombstone-freeze packet
    // (2026-07-12) moved /activities/{activityId} + challenge
    // /participants/{uid} out of EXPLICITLY_EXEMPT into the fully-frozen
    // set; crews retirement (2026-07-20) removed /groups/{crewId}
    // (client-locked, no freeze surface remains) (→31); push packets
    // 17+19 rules lock (2026-08-03, re-cut of #1635) removed
    // /users/{uid}/devices — client-locked like crews, freeze moved into
    // the callables' actor-lock (→30). This list is a
    // curated freeze-verification SUBSET; the
    // full drift inventory (with its own count) lives in
    // accountDeletionWriteRulesSnapshot.test.ts.
    // Connected training adds one owner-writable Health receipt collection.
    // Trim1 call 3(b) (2026-11-12) removed /partnerBonds/{bondId} (→30).
    // App1 Q38 (2026-11-13) added /users/{uid}/hiddenPosts (→31).
    // Compat1 (2026-12-19) removed /users/{uid}/weights, which nothing
    // reads or writes, to the default deny (→30).
    // What a person adds for themselves (2026-12-30): customExercises,
    // crossTraining and customIntervals (→33).
    expect(PROTECTED_PATHS.length).toBe(33);
  });
});
