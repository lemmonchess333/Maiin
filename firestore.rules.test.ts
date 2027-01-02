/**
 * Firestore rules unit tests — users/{uid}/public/{doc}.
 *
 * Runs against the Firestore emulator. Skipped automatically when
 * FIRESTORE_EMULATOR_HOST is not set so `npm test` still passes in envs
 * without the emulator running.
 *
 * To run locally:
 *
 *   # install emulator binaries once (requires Java on the host)
 *   npm install -g firebase-tools
 *
 *   # run the emulator, then the tests against it
 *   firebase emulators:exec --only firestore 'vitest run firestore.rules.test.ts'
 *
 * Or: start the emulator in one terminal and, in another,
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run firestore.rules.test.ts
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  getDocsFromServer,
  collection,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  serverTimestamp,
  Timestamp,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  type Firestore,
} from "firebase/firestore";
import { CAPTION_MAX } from "./src/lib/activityPost";
import { DISPLAY_NAME_MAX } from "./src/lib/displayName";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const REQUIRE_EMULATOR = process.env.REQUIRE_FIRESTORE_EMULATOR === "1";
if (REQUIRE_EMULATOR && !EMULATOR_HOST) {
  // CI gate: when REQUIRE_FIRESTORE_EMULATOR=1, missing FIRESTORE_EMULATOR_HOST
  // is a hard failure, not a silent skip. Deployment-branch CI must
  // set REQUIRE_FIRESTORE_EMULATOR=1 to ensure rules evidence is real.
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1. " +
      "Start the Firestore emulator (e.g. `firebase emulators:exec --only firestore,auth ...`) before running this test."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

const OWNER_UID = "owner-uid";
const OTHER_UID = "other-uid";
const PROJECT_ID = "tropos-rules-test";
/** Token claims for a verified account. Public-content creates
 *  (activities, space posts) require `email_verified`; every context that
 *  CREATES one carries this so the assertion under test is the field rule
 *  it names, not the verification gate. */
const VERIFIED = { email_verified: true };

/**
 * Every value a client can legitimately put in a photo field: the Storage
 * download URL of a screened upload (profilePhotoUpload appends `&v=`), a
 * Google sign-in avatar and the Apple CDN. Anything else loads as an
 * <img src> on a stranger's device, so it is a tracking pixel or a photo
 * nobody screened.
 */
const ALLOWED_PHOTO_URLS = [
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2Fowner-uid%2Favatar.jpg?alt=media&v=1",
  "https://lh3.googleusercontent.com/a/ACg8ocIabcdefg=s96-c",
  "https://appleid.cdn-apple.com/static/bin/avatar/123.jpg",
];
/** This project's bucket, in a screened folder: the host alone admits any
 *  Firebase project's bucket. */
const PHOTO_URL_ORIGIN =
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2F";
/** Arbitrary host, suffix-phishing host, http downgrade, two non-http
 *  schemes, and a 2049-char value on an allowed origin (the size cap). */
const REJECTED_PHOTO_URLS = [
  "https://pixel-tracker.example/pixel?uid=victim",
  // Another Firebase project's bucket: the same host, someone else's
  // access logs.
  "https://firebasestorage.googleapis.com/v0/b/attacker.appspot.com/o/pixel.jpg",
  "https://lh3.googleusercontent.com.evil.com/a/ACg8ocIabcdefg=s96-c",
  "http://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/y.jpg",
  "javascript:alert(1)",
  "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
  PHOTO_URL_ORIGIN + "a".repeat(2049 - PHOTO_URL_ORIGIN.length),
  // A browser resolves the dot segments before it fetches: this loads
  // from another project's bucket.
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.appspot.com/o/../../attacker-proj.appspot.com/o/pixel.png?alt=media",
  // This project's bucket, a folder the photo screen never checks.
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/progress-photos%2Fowner-uid%2Fx.jpg?alt=media",
  // Google's host, a shared Google Photos image rather than an avatar.
  "https://lh3.googleusercontent.com/pw/AP1GczSynthetic=w600",
];

suite("firestore.rules — users/{uid}/public/{doc}", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  it("authed user reads another user's public profile", async () => {
    // Seed a public doc via admin bypass so the read path can be tested
    // independent of the write rule.
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "users", OWNER_UID, "public", "profile"), {
        uid: OWNER_UID,
        displayName: "Owner",
        photoURL: null,
        athleteType: "Lifter",
        currentStreak: 5,
        longestStreak: 10,
        createdAt: serverTimestamp(),
      });
    });

    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertSucceeds(
      getDoc(doc(otherDb, "users", OWNER_UID, "public", "profile"))
    );
  });

  it("unauthed user reads a public profile — fails", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "users", OWNER_UID, "public", "profile"),
        {
          uid: OWNER_UID,
          displayName: "Owner",
          photoURL: null,
          athleteType: "Lifter",
          currentStreak: 0,
          longestStreak: 0,
          createdAt: serverTimestamp(),
        }
      );
    });

    const anonDb = env.unauthenticatedContext().firestore();
    await assertFails(
      getDoc(doc(anonDb, "users", OWNER_UID, "public", "profile"))
    );
  });

  it("owner writes all allowlisted fields — succeeds", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, "users", OWNER_UID, "public", "profile"), {
        uid: OWNER_UID,
        displayName: "Owner",
        photoURL: null,
        athleteType: "Lifter",
        currentStreak: 3,
        longestStreak: 7,
        createdAt: serverTimestamp(),
      })
    );
  });

  it("owner writes displayName + displayNameLower (the rename mirror) — succeeds", async () => {
    // Regression: the search case-insensitivity mirror field displayNameLower
    // was missing from the allowlist, so every rename (committed as an atomic
    // batch of the main user doc + this public doc) was permission-denied.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { displayName: "Myles", displayNameLower: "myles" },
        { merge: true }
      )
    );
  });

  it("owner opts into a race identity (known space id) — succeeds", async () => {
    // SOC-P2f — trainingForSpaceId is the self-declared "Training for
    // {race}" public identity. Rules gate the VALUE to null or a known
    // space id; the client chip gates display to upcoming race-kind defs.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { trainingForSpaceId: "london-marathon" },
        { merge: true }
      )
    );
  });

  it("owner opts back out (null) — succeeds", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { trainingForSpaceId: null },
        { merge: true }
      )
    );
  });

  it("rejects an arbitrary string as a race identity", async () => {
    // The closed-vocabulary gate: a public cross-user-readable field
    // must not carry free text.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { trainingForSpaceId: "my totally real marathon" },
        { merge: true }
      )
    );
  });

  it("rejects a non-string race identity", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { trainingForSpaceId: 42 },
        { merge: true }
      )
    );
  });

  it("owner writes a badgeSummary — fails (the server's, App1 Q33)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { badgeSummary: { earnedMap: {}, count: 0 } },
        { merge: true }
      )
    );
  });

  it("owner writes an unknown field — fails (fail-closed)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID, "public", "profile"), {
        uid: OWNER_UID,
        displayName: "Owner",
        photoURL: null,
        athleteType: "Lifter",
        currentStreak: 0,
        longestStreak: 0,
        createdAt: serverTimestamp(),
        pwned: true, // <- disallowed by hasOnly()
      })
    );
  });

  it("non-owner writes even an allowlisted field — fails", async () => {
    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      setDoc(
        doc(otherDb, "users", OWNER_UID, "public", "profile"),
        { displayName: "Hacked" },
        { merge: true }
      )
    );
  });

  // ── photoURL value gate ───────────────────────────────────────────
  // The rule allows photoURL to be: absent, null, "", or a URL matching
  // one of three CDN prefixes (Firebase Storage, Google OAuth, Apple
  // OAuth). Everything else fails closed. These tests pin every branch
  // so a regression in the rule (e.g. relaxing one of the regexes,
  // dropping the null check) surfaces here.

  it("photoURL = null passes (no-photo state for OAuth-less signups)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoURL: null },
        { merge: true }
      )
    );
  });

  it("photoURL = empty string passes (removeProfilePhoto clear state)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoURL: "" },
        { merge: true }
      )
    );
  });

  it("photoURL on Firebase Storage CDN passes (custom upload)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL:
            "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2Fowner-uid%2Favatar.jpg?alt=media",
        },
        { merge: true }
      )
    );
  });

  it("photoURL on Google OAuth CDN passes (Google sign-in)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL: "https://lh3.googleusercontent.com/a/ACg8ocIabcdefg=s96-c",
        },
        { merge: true }
      )
    );
  });

  it("photoURL on Apple OAuth CDN passes (Apple sign-in)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoURL: "https://appleid.cdn-apple.com/static/bin/avatar/123.jpg" },
        { merge: true }
      )
    );
  });

  it("photoURL on an arbitrary external origin — fails", async () => {
    // The bedrock negative: a malicious owner pointing photoURL at
    // their own tracking endpoint would harvest IPs from every
    // viewer of their leaderboard / kudos / social row. The CDN
    // allow-list closes this.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoURL: "https://pixel-tracker.example/pixel?uid=victim" },
        { merge: true }
      )
    );
  });

  it("photoURL with a near-miss prefix (suffix phishing) — fails", async () => {
    // `https://lh3.googleusercontent.com.evil.com/...` matches a
    // naive `startsWith` but the rule anchors with `^` so this
    // fails. Pin the anchor.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL:
            "https://lh3.googleusercontent.com.evil.com/a/ACg8ocIabcdefg=s96-c",
        },
        { merge: true }
      )
    );
  });

  it("photoURL with javascript: scheme — fails", async () => {
    // `<img src>` ignores `javascript:` but defence-in-depth: keep it
    // out of Firestore in the first place.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoURL: "javascript:alert(1)" },
        { merge: true }
      )
    );
  });

  it("photoURL with data: scheme — fails", async () => {
    // data: could embed arbitrary bytes / scripts (SVG executes JS).
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL: "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
        },
        { merge: true }
      )
    );
  });

  it("photoURL with plain http (not https) on Firebase Storage — fails", async () => {
    // The regex anchors `^https://` — a downgrade attack would
    // strip the s. Pin that http:// is not accepted even for the
    // allowed hosts.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL:
            "http://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/y.jpg",
        },
        { merge: true }
      )
    );
  });

  it("a stored photo the gate refuses blocks no other write; a new one is checked", async () => {
    // Every write here is a merge, so the stored photo is in each request.
    // One written before the gate took its present shape must not refuse
    // the streak mirror or a rename, and must not be a way back in.
    const stored =
      "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.appspot.com/o/old-avatar.jpg?alt=media";
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "users", OWNER_UID, "public", "profile"),
        {
          uid: OWNER_UID,
          displayName: "Owner",
          photoURL: stored,
        }
      );
    });
    const ref = doc(
      env.authenticatedContext(OWNER_UID).firestore(),
      "users",
      OWNER_UID,
      "public",
      "profile"
    );
    await assertSucceeds(
      setDoc(ref, { currentStreak: 5, longestStreak: 9 }, { merge: true })
    );
    await assertSucceeds(
      setDoc(
        ref,
        { displayName: "Owner Two", photoURL: stored },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        ref,
        {
          photoURL: "https://lh3.googleusercontent.com/pw/AP1GczSynthetic=w600",
        },
        { merge: true }
      )
    );
    await assertSucceeds(
      setDoc(ref, { photoURL: ALLOWED_PHOTO_URLS[0] }, { merge: true })
    );
  });

  it("partial update without photoURL passes (field-absent branch)", async () => {
    // The rule short-circuits when photoURL isn't in the write — a
    // streak-only bump shouldn't fail just because no photoURL was
    // sent. Pin the absent-field branch separately from null/empty.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { currentStreak: 5, longestStreak: 9 },
        { merge: true }
      )
    );
  });

  it("photoURL at the 2048-char cap passes; one char more fails", async () => {
    // The cap is what stops the field carrying a payload. Both sides are
    // pinned so an off-by-one cannot silently reject a real URL.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL:
            PHOTO_URL_ORIGIN + "a".repeat(2048 - PHOTO_URL_ORIGIN.length),
        },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoURL:
            PHOTO_URL_ORIGIN + "a".repeat(2049 - PHOTO_URL_ORIGIN.length),
        },
        { merge: true }
      )
    );
  });

  // ── photoStoragePath value gate ───────────────────────────────────
  // The rule constrains photoStoragePath to `^profile-photos/${uid}/.*`
  // so a malicious caller can't write a value that would trick a
  // future cleanup path into deleting someone else's blob.

  it("photoStoragePath under the owner's folder — passes", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: `profile-photos/${OWNER_UID}/avatar.jpg` },
        { merge: true }
      )
    );
  });

  it("photoStoragePath null — passes (OAuth-only / cleared state)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: null },
        { merge: true }
      )
    );
  });

  it("photoStoragePath empty string — passes (cleared state)", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: "" },
        { merge: true }
      )
    );
  });

  it("photoStoragePath pointing at another user's folder — fails", async () => {
    // The attack the gate exists to prevent: writing a path that a
    // future cleanup hook would treat as the owner's blob, deleting
    // someone else's photo when the owner clears theirs.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: `profile-photos/${OTHER_UID}/avatar.jpg` },
        { merge: true }
      )
    );
  });

  it("photoStoragePath outside profile-photos prefix — fails", async () => {
    // Anchor check: a path that doesn't start with the expected
    // prefix at all gets rejected.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: `../etc/passwd` },
        { merge: true }
      )
    );
  });

  it("photoStoragePath with traversal segments or excessive length — fails", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { photoStoragePath: `profile-photos/${OWNER_UID}/..avatar.jpg` },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        {
          photoStoragePath: `profile-photos/${OWNER_UID}/${"a".repeat(300)}.jpg`,
        },
        { merge: true }
      )
    );
  });

  it("activities create rejects activityId containing regex metacharacters", async () => {
    const ownerDb = env
      .authenticatedContext(OWNER_UID, { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(ownerDb, "activities", "x|.*|y"), {
        authorId: OWNER_UID,
        authorName: "Owner",
        type: "run",
        visibility: "private",
        requestedVisibility: "public",
        createdAt: serverTimestamp(),
        kudosCount: 0,
        commentCount: 0,
        routePreview: [
          { lat: 51.5, lon: -0.1 },
          { lat: 51.51, lon: -0.11 },
        ],
        routeMap: {
          light: "https://evil.example/a",
          dark: "https://evil.example/a",
        },
      })
    );
  });

  it("partial update without photoStoragePath passes (field-absent branch)", async () => {
    // Same absent-field short-circuit semantics as photoURL.
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "public", "profile"),
        { displayName: "Owner" },
        { merge: true }
      )
    );
  });
});

suite("firestore.rules — Apple Health workout receipts", () => {
  let env: RulesTestEnvironment;
  const runPath = ["users", OWNER_UID, "runs", "run-1"] as const;
  const receiptPath = [
    "users",
    OWNER_UID,
    "healthWorkoutExports",
    "run-1",
  ] as const;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });
  afterAll(async () => env?.cleanup());
  beforeEach(async () => {
    await env.clearFirestore();
  });

  it("allows a receipt for an existing run, then a deletion marker and acknowledgement", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ...runPath), { duration: 60 });
    });
    const owner = env.authenticatedContext(OWNER_UID).firestore();
    const receipt = doc(owner, ...receiptPath);
    await assertSucceeds(
      setDoc(receipt, {
        runId: "run-1",
        state: "attempted",
        revision: "v1",
        workoutId: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(receipt, { state: "exported", workoutId: "hk-1" }, { merge: true })
    );
    await assertFails(
      setDoc(receipt, { state: "pending-delete" }, { merge: true })
    );
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), ...runPath));
    });
    await assertSucceeds(
      setDoc(receipt, { state: "pending-delete" }, { merge: true })
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(owner, "users", OWNER_UID, "healthWorkoutExports"),
          where("state", "==", "pending-delete"),
          limit(50)
        )
      )
    );
    await assertFails(setDoc(receipt, { state: "exported" }, { merge: true }));
    await assertSucceeds(deleteDoc(receipt));
    await assertFails(setDoc(receipt, { runId: "run-1", state: "attempted" }));
  });

  it("keeps another account and anonymous clients out of the receipt", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ...receiptPath), {
        runId: "run-1",
        state: "pending-delete",
      });
    });
    const other = env.authenticatedContext(OTHER_UID).firestore();
    const anonymous = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(other, ...receiptPath)));
    await assertFails(deleteDoc(doc(other, ...receiptPath)));
    await assertFails(getDoc(doc(anonymous, ...receiptPath)));
  });
});

/**
 * PR K (audit P1 #11): rules tests for /challenges.
 *
 * Pre-PR-K `write: if request.auth != null` let any authed user
 * create junk documents with arbitrary IDs and overwrite existing
 * seeded entries. These tests pin the tightened ruleset:
 *
 *   - reads stay open to any authed user
 *   - creates are limited to the three known docId prefixes
 *     (weekly- / monthly- / seasonal-)
 *   - updates + deletes are locked to admin SDK
 *   - participant docs remain owner-only writes
 *
 * Run via: firebase emulators:exec --only firestore \
 *          'vitest run firestore.rules.test.ts'
 */
suite("firestore.rules — /challenges", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID + "-challenges",
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  const validChallengeData = {
    name: "Weekly Warrior",
    description: "Log workouts this week",
    type: "weekly",
    metric: "workout_count",
    icon: "trophy",
    tiers: { bronze: 2, silver: 4, gold: 6 },
    startDate: new Date(),
    endDate: new Date(),
    participantCount: 0,
    createdAt: serverTimestamp(),
  };

  it("authed user reads challenges — succeeds", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, "challenges", "weekly-2026-01-01")));
  });

  it("unauthed user reads challenges — fails", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "challenges", "weekly-2026-01-01")));
  });

  // Challenge docs are SERVER-OWNED — materialised by the rolloverChallenges
  // scheduled function via the Admin SDK (which bypasses rules). No client may
  // create, update, or delete a /challenges doc, regardless of id prefix or
  // body shape. (Pre-2026-06 the create rule accepted any authenticated write
  // to the five time-windowed prefixes subject to isValidChallengeBody() —
  // that let any browser create global product metadata, the same anti-pattern
  // the repo had already fixed for default crews. isValidChallengeBody() is
  // retained in firestore.rules but is now unreachable.)

  it("authed user creates a valid-prefix challenge — fails (server-owned)", async () => {
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(db, "challenges", "weekly-2026-01-01"), validChallengeData)
    );
  });

  it("authed user creates a group-goal challenge — fails (server-owned)", async () => {
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(db, "challenges", "group-goal-2026-01-01"), validChallengeData)
    );
  });

  it("authed user updates an existing challenge — fails (server-owned)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(db, "challenges", "weekly-2026-01-01"),
        { name: "Hijacked" },
        { merge: true }
      )
    );
  });

  it("authed user deletes a challenge — fails (server-owned)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(deleteDoc(doc(db, "challenges", "weekly-2026-01-01")));
  });

  // The community goal's total and runner count are the server's
  // (functions/lib/communityGoal.js): every signed-in reader sees them,
  // and no client moves them, its own runs included.
  it("authed user reads a group goal's total — succeeds", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "group-goal-2026-01-01"),
        {
          ...validChallengeData,
          collectiveTarget: 1000,
          collectiveMeters: 412000,
          collectiveRunners: 7,
        }
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      getDoc(doc(db, "challenges", "group-goal-2026-01-01"))
    );
  });

  it("authed user moves a group goal's total or runners — fails (server-owned)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "group-goal-2026-01-01"),
        {
          ...validChallengeData,
          collectiveTarget: 1000,
          collectiveMeters: 412000,
          collectiveRunners: 7,
        }
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    const ref = doc(db, "challenges", "group-goal-2026-01-01");
    await assertFails(
      setDoc(ref, { collectiveMeters: 1000000 }, { merge: true })
    );
    await assertFails(setDoc(ref, { collectiveRunners: 8 }, { merge: true }));
    await assertFails(setDoc(ref, { collectiveMeters: 0 }, { merge: true }));
  });

  it("unauthed user creates a challenge — fails", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(
      setDoc(doc(db, "challenges", "weekly-2026-01-01"), validChallengeData)
    );
  });

  it("owner writes their participant doc — succeeds", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    // A real client join (useChallenges.joinChallenge): currentValue starts
    // at 0, tierAchieved null — both server-owned thereafter. The old test
    // body { progress, tier } used field names the app never writes and that
    // the create allowlist now correctly rejects.
    await assertSucceeds(
      setDoc(
        doc(db, "challenges", "weekly-2026-01-01", "participants", OWNER_UID),
        { currentValue: 0, tierAchieved: null, joinedAt: serverTimestamp() }
      )
    );
  });

  it("owner CANNOT join with a forged non-zero currentValue — server-owned", async () => {
    // Core of the 2026-06 audit finding: currentValue / tierAchieved are
    // server-owned (syncChallengeProgress, Admin SDK). A client join must
    // start neutral; a forged base value would bake into the world-readable
    // leaderboard (sorted by currentValue desc).
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(db, "challenges", "weekly-2026-01-01", "participants", OWNER_UID),
        { currentValue: 99, tierAchieved: "gold", joinedAt: serverTimestamp() }
      )
    );
  });

  it("owner CANNOT bump currentValue on update — server-owned", async () => {
    // Seed a valid participant doc, then attempt a client-side progress bump.
    // The update rule permits only cosmetic identity (displayName/photoURL);
    // any diff touching currentValue/tierAchieved is denied.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
      await setDoc(
        doc(
          ctx.firestore(),
          "challenges",
          "weekly-2026-01-01",
          "participants",
          OWNER_UID
        ),
        { currentValue: 0, tierAchieved: null, joinedAt: serverTimestamp() }
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(db, "challenges", "weekly-2026-01-01", "participants", OWNER_UID),
        { currentValue: 500, tierAchieved: "gold" },
        { merge: true }
      )
    );
  });

  it("other user writes someone else's participant doc — fails", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
    });
    const db = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      setDoc(
        doc(db, "challenges", "weekly-2026-01-01", "participants", OWNER_UID),
        { progress: 99, tier: "gold" }
      )
    );
  });

  it("authed user reads another user's participant doc — succeeds (leaderboard reads)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "challenges", "weekly-2026-01-01"),
        validChallengeData
      );
      await setDoc(
        doc(
          ctx.firestore(),
          "challenges",
          "weekly-2026-01-01",
          "participants",
          OWNER_UID
        ),
        { progress: 5, tier: "silver" }
      );
    });
    const db = env.authenticatedContext(OTHER_UID).firestore();
    await assertSucceeds(
      getDoc(
        doc(db, "challenges", "weekly-2026-01-01", "participants", OWNER_UID)
      )
    );
  });

  // ── participant photoURL value gate ─────────────────────────────────
  // The participant row renders on the world-readable leaderboard, so its
  // photoURL is loaded by every viewer. joinChallenge copies the public
  // profile's photoURL and omits the field when there is none.
  describe("participant photoURL value gate", () => {
    const CHALLENGE = "weekly-2026-01-01";
    const seedChallenge = () =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "challenges", CHALLENGE),
          validChallengeData
        );
      });
    const join = (photoURL: unknown) => ({
      currentValue: 0,
      tierAchieved: null,
      joinedAt: serverTimestamp(),
      photoURL,
    });

    it("join with a Storage, Google or Apple avatar succeeds", async () => {
      await seedChallenge();
      const db = env.authenticatedContext(OWNER_UID).firestore();
      const ref = doc(db, "challenges", CHALLENGE, "participants", OWNER_UID);
      for (const photoURL of ALLOWED_PHOTO_URLS) {
        await assertSucceeds(setDoc(ref, join(photoURL)));
        // Leave so the next iteration is a fresh join, not an update.
        await assertSucceeds(deleteDoc(ref));
      }
    });

    it("join with any other origin, scheme, size or type fails", async () => {
      await seedChallenge();
      const db = env.authenticatedContext(OWNER_UID).firestore();
      const ref = doc(db, "challenges", CHALLENGE, "participants", OWNER_UID);
      for (const photoURL of [...REJECTED_PHOTO_URLS, 42]) {
        await assertFails(setDoc(ref, join(photoURL)));
      }
    }, 30_000);

    it("no client update, not even the photo or name a join may carry", async () => {
      // identityResync carries a new public name and photo to the row
      // with the Admin SDK; a client rename skipped the word filter.
      await seedChallenge();
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(
            ctx.firestore(),
            "challenges",
            CHALLENGE,
            "participants",
            OWNER_UID
          ),
          { ...join(ALLOWED_PHOTO_URLS[1]), displayName: "Owner" }
        );
        await setDoc(
          doc(ctx.firestore(), "users", OWNER_UID, "public", "profile"),
          { displayName: "Owner Two" }
        );
      });
      const db = env.authenticatedContext(OWNER_UID).firestore();
      const ref = doc(db, "challenges", CHALLENGE, "participants", OWNER_UID);
      await assertFails(
        setDoc(ref, { photoURL: ALLOWED_PHOTO_URLS[2] }, { merge: true })
      );
      await assertFails(
        setDoc(ref, { displayName: "Owner Two" }, { merge: true })
      );
      await assertFails(
        setDoc(ref, { displayName: "anything-unscreened" }, { merge: true })
      );
      // The row is still there to leave.
      await assertSucceeds(deleteDoc(ref));
    });
  });

  // ── the leaderboard name is the public profile's ───────────────────
  // The board renders displayName to every signed-in viewer. The public
  // profile's name is the one the word filter screens; the private user
  // document's is not.
  describe("participant displayName is the public profile's", () => {
    const CHALLENGE = "weekly-2026-01-01";
    const joinAs = (displayName?: unknown) => ({
      currentValue: 0,
      tierAchieved: null,
      joinedAt: serverTimestamp(),
      ...(displayName === undefined ? {} : { displayName }),
    });
    const seed = (profile: Record<string, unknown> | null) =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "challenges", CHALLENGE),
          validChallengeData
        );
        await setDoc(doc(ctx.firestore(), "users", OWNER_UID), {
          displayName: "Private unscreened",
        });
        if (profile) {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "public", "profile"),
            profile
          );
        }
      });
    const ref = () =>
      doc(
        env.authenticatedContext(OWNER_UID).firestore(),
        "challenges",
        CHALLENGE,
        "participants",
        OWNER_UID
      );

    it("a join with the public name succeeds; any other name fails", async () => {
      await seed({ displayName: "Owner" });
      await assertFails(setDoc(ref(), joinAs("Private unscreened")));
      await assertFails(setDoc(ref(), joinAs("anything-unscreened")));
      await assertFails(setDoc(ref(), joinAs(null)));
      await assertSucceeds(setDoc(ref(), joinAs("Owner")));
    });

    it("with no public profile or name, only a join without a name succeeds", async () => {
      await seed(null);
      await assertFails(setDoc(ref(), joinAs("Owner")));
      await assertSucceeds(setDoc(ref(), joinAs()));
      await assertSucceeds(deleteDoc(ref()));
      await seed({ displayName: null });
      await assertFails(setDoc(ref(), joinAs("Owner")));
      await assertSucceeds(setDoc(ref(), joinAs()));
    });
  });

  // ── joining closes when the challenge ends ──────────────────────────
  describe("a join after the challenge has ended", () => {
    const CHALLENGE = "weekly-2026-01-01";
    const HOUR = 3_600_000;
    const seedEndingAt = (endMs: number) =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "challenges", CHALLENGE), {
          ...validChallengeData,
          startDate: Timestamp.fromMillis(endMs - 7 * 24 * HOUR),
          endDate: Timestamp.fromMillis(endMs),
        });
      });
    const joinRef = () =>
      doc(
        env.authenticatedContext(OWNER_UID).firestore(),
        "challenges",
        CHALLENGE,
        "participants",
        OWNER_UID
      );
    const join = {
      currentValue: 0,
      tierAchieved: null,
      joinedAt: serverTimestamp(),
    };

    it("is refused once the last local midnight anywhere has passed", async () => {
      await seedEndingAt(Date.now() - 13 * HOUR);
      await assertFails(setDoc(joinRef(), join));
    });

    it("is accepted while the challenge may still be running somewhere", async () => {
      await seedEndingAt(Date.now() - 11 * HOUR);
      await assertSucceeds(setDoc(joinRef(), join));
    });

    it("is accepted for a running challenge", async () => {
      await seedEndingAt(Date.now() + 3 * 24 * HOUR);
      await assertSucceeds(setDoc(joinRef(), join));
    });
  });
});

/**
 * /audit_checkout_sessions — server-only collection.
 *
 * Written by the createCheckoutSession Cloud Function on successful
 * Stripe session creation. Clients must never read or write. The
 * default-deny rule at the top of firestore.rules covers this, plus
 * the explicit `allow read, write: if false` block we added
 * doubles as documentation. These tests pin the negative-space so a
 * future "let me expose this to an admin dashboard" instinct gets
 * caught in CI rather than at runtime.
 */
suite("firestore.rules — /audit_checkout_sessions", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID + "-audit",
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  it("unauthenticated client cannot read", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "audit_checkout_sessions", "any-doc")));
  });

  it("authenticated client cannot read", async () => {
    // Even a signed-in user must not see audit records — they
    // include other users' uids and checkout metadata.
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(getDoc(doc(db, "audit_checkout_sessions", "any-doc")));
  });

  it("authenticated client cannot create", async () => {
    // Only Admin SDK (the Cloud Function) writes. A client trying
    // to forge an audit entry must be denied.
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(db, "audit_checkout_sessions", "forged"), {
        uid: OWNER_UID,
        stripeSessionId: "cs_forged",
      })
    );
  });

  it("authenticated client cannot overwrite an existing doc", async () => {
    // Seed via admin context (bypasses rules), then attempt a
    // client write — must fail.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "audit_checkout_sessions", "seeded"), {
        uid: OWNER_UID,
        stripeSessionId: "cs_seeded",
      });
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(db, "audit_checkout_sessions", "seeded"), {
        uid: OWNER_UID,
        stripeSessionId: "cs_overwritten",
      })
    );
  });
});

/**
 * Phase B1: plan-adherence metadata on /users/{uid}/runs/{doc}.
 *
 * The runs rule is owner-only read/write with NO field allowlist,
 * so additive top-level fields should permit through unchanged.
 * This suite pins that the new 10 fields don't accidentally trip
 * any future rule tightening that adds field constraints, and
 * that the non-owner deny still holds with the richer doc shape.
 *
 * Treated as a regression-net for the rule contract more than a
 * security claim per se — Phase B1 doesn't add a new rule, just
 * relies on the existing one.
 */
suite("firestore.rules — users/{uid}/runs/{doc} (plan metadata)", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID + "-runs-planmeta",
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  function fullPlanMetadataRunDoc() {
    return {
      // Subset of the real run doc — enough fields to pass the
      // create + the new metadata block.
      distance: 5000,
      duration: 1500,
      completedAt: serverTimestamp(),
      activityType: "tempo",
      // Phase B1 metadata — 10 top-level fields
      planMode: "race_prep",
      planSource: "today_plan",
      plannedRunDayIndex: 2,
      plannedTemplateId: "tempo_20",
      plannedTemplateType: "tempo",
      actualTemplateId: "tempo_20",
      matchedPlanExact: true,
      matchedPlanType: true,
      offPlan: false,
      planWeekIndex: 2,
      planTotalWeeks: 8,
    };
  }

  it("owner can write a run doc carrying the full plan-metadata block", async () => {
    // Bedrock: the runs rule has no allowlist, so the 10 new
    // fields land without issue. If a future rule edit adds a
    // field constraint, this test surfaces it.
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(db, "users", OWNER_UID, "runs", "r1"),
        fullPlanMetadataRunDoc()
      )
    );
  });

  it("owner can write a run doc with freeform-default null metadata", async () => {
    // Freeform users still write the metadata block — all
    // plan-related fields land as null. Pin that null values
    // don't trip any rule.
    const db = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, "users", OWNER_UID, "runs", "r2"), {
        distance: 5000,
        duration: 1500,
        completedAt: serverTimestamp(),
        activityType: "freerun",
        planMode: "freeform",
        planSource: "manual",
        plannedRunDayIndex: null,
        plannedTemplateId: null,
        plannedTemplateType: null,
        actualTemplateId: null,
        matchedPlanExact: null,
        matchedPlanType: null,
        offPlan: false,
        planWeekIndex: null,
        planTotalWeeks: null,
      })
    );
  });

  it("non-owner cannot write to another user's run doc, even with valid metadata", async () => {
    // Owner-only write rule still holds — the new metadata fields
    // don't relax the auth boundary.
    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      setDoc(
        doc(otherDb, "users", OWNER_UID, "runs", "r3"),
        fullPlanMetadataRunDoc()
      )
    );
  });

  it("unauthed cannot read another user's run doc", async () => {
    // Pin that adding metadata didn't accidentally open cross-user
    // reads (the audit doc has separate read rules; runs are owner
    // -only read).
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "users", OWNER_UID, "runs", "r4"),
        fullPlanMetadataRunDoc()
      );
    });
    const anonDb = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, "users", OWNER_UID, "runs", "r4")));
  });
});

/**
 * R1A-Deletion Chunk 2 — write-freeze rules for accountDeletionRequests
 * active statuses.
 *
 * For each protected user-owned write path, prove:
 *   1. Owner writes succeed when no deletion ledger doc exists.
 *   2. Owner writes succeed when ledger doc exists with non-active status
 *      ('requested' / 'completed' / 'cancelled').
 *   3. Owner writes FAIL when ledger doc status is in the active set
 *      ('running' / 'failed_cleanup' / 'pending_cleanup' /
 *       'pending_auth_deletion' / 'operator_review').
 *   4. Owner reads still succeed during the freeze (the in-progress UI
 *      needs to render durably).
 *   5. Client cannot write to accountDeletionRequests / deletedAccounts
 *      / deletedBillingIdentities / paymentEventsPostDeletion under any
 *      circumstances.
 *   6. Client CAN read their own accountDeletionRequests doc (UI needs).
 *
 * Active-status cases are exercised for a representative path
 * (users/{uid}/meals) since the rule pattern is identical across all
 * user-owned subcollections. Public profile and feeds get their own
 * tests because they have additional write conditions beyond owner-check.
 */

const ACTIVE_STATUSES = [
  "running",
  "failed_cleanup",
  "pending_cleanup",
  "pending_auth_deletion",
  "operator_review",
] as const;

const NON_ACTIVE_STATUSES = ["requested", "completed", "cancelled"] as const;

suite("firestore.rules — R1A write-freeze (active deletion)", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  async function seedDeletionStatus(uid: string, status: string) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accountDeletionRequests", uid), {
        uid,
        status,
        operationId: `op-${status}`,
        leaseGeneration: 1,
        startedAt: serverTimestamp(),
      });
    });
  }

  /* An account that accepts every follower (Polish2: absent means each
     follower waits to be accepted), so a refused follow below is refused
     for the reason the test names. */
  async function seedOpenAccount(uid: string) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", uid), {
        approveFollowers: false,
      });
    });
  }

  it("owner writes meals succeed when no ledger doc exists", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, "users", OWNER_UID, "meals", "m1"), {
        text: "test",
        createdAt: serverTimestamp(),
      })
    );
  });

  for (const status of NON_ACTIVE_STATUSES) {
    it(`owner writes meals succeed when ledger status is '${status}' (non-active)`, async () => {
      await seedDeletionStatus(OWNER_UID, status);
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        setDoc(doc(ownerDb, "users", OWNER_UID, "meals", "m1"), {
          text: "test",
          createdAt: serverTimestamp(),
        })
      );
    });
  }

  for (const status of ACTIVE_STATUSES) {
    it(`owner writes meals FAIL when ledger status is '${status}' (active)`, async () => {
      await seedDeletionStatus(OWNER_UID, status);
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "users", OWNER_UID, "meals", "m1"), {
          text: "test",
          createdAt: serverTimestamp(),
        })
      );
    });
  }

  it("owner reads succeed during the freeze (running status)", async () => {
    await seedDeletionStatus(OWNER_UID, "running");
    // seed a meal doc bypass-rules so the read path can be tested
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", OWNER_UID, "meals", "m1"), {
        text: "x",
      });
    });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      getDoc(doc(ownerDb, "users", OWNER_UID, "meals", "m1"))
    );
  });

  it("owner writes to users/{uid} root FAIL during running status", async () => {
    await seedDeletionStatus(OWNER_UID, "running");
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID),
        { displayName: "Renamed mid-deletion" },
        { merge: true }
      )
    );
  });

  it("owner writes public profile FAIL during running status", async () => {
    await seedDeletionStatus(OWNER_UID, "running");
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID, "public", "profile"), {
        uid: OWNER_UID,
        displayName: "X",
        photoURL: null,
        athleteType: "Lifter",
        currentStreak: 0,
        longestStreak: 0,
        createdAt: serverTimestamp(),
      })
    );
  });

  it("follow creation FAILS when EITHER side is mid-deletion", async () => {
    // Owner mid-deletion: cannot create their own follow.
    await seedOpenAccount(OTHER_UID);
    await seedDeletionStatus(OWNER_UID, "running");
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "following", OWNER_UID, "users", OTHER_UID), {
        followedAt: Timestamp.now(),
      })
    );
  });

  it("follow creation FAILS when target is mid-deletion", async () => {
    await seedOpenAccount(OTHER_UID);
    await seedDeletionStatus(OTHER_UID, "running");
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "following", OWNER_UID, "users", OTHER_UID), {
        followedAt: Timestamp.now(),
      })
    );
  });

  /* Blocking severs the follow edges at block time (`blockUser` deletes all
     four docs, the cases at the end of this block) — but nothing stopped
     the blocked user simply FOLLOWING AGAIN.
     The follow write is a direct client write, and these rules allowed any
     authenticated user to create `followers/{anyone}/users/{self}`. Fan-out
     reads `followers/{author}`, so a re-follow put the author's activities
     straight back into the blocked user's feed.

     That made blocking bypassable BY THE BLOCKED PARTY, which is the one
     thing it must not be. Client-side feed filtering cannot help here: the
     blocked user's own filter list does not contain the person who blocked
     THEM. */
  async function seedBlock(blocker: string, blocked: string) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "blocks", blocker, "users", blocked), {
        blockedAt: serverTimestamp(),
      });
    });
  }

  it("a blocked user CANNOT re-follow the person who blocked them", async () => {
    await seedOpenAccount(OWNER_UID);
    await seedBlock(OWNER_UID, OTHER_UID);
    const blockedDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      setDoc(doc(blockedDb, "following", OTHER_UID, "users", OWNER_UID), {
        followedAt: Timestamp.now(),
      })
    );
    // The followers doc is the one that drives fan-out.
    await assertFails(
      setDoc(doc(blockedDb, "followers", OWNER_UID, "users", OTHER_UID), {
        followedAt: Timestamp.now(),
      })
    );
  });

  it("a blocker cannot follow the person they blocked either", async () => {
    // Otherwise the block is a one-way mirror. Unblock first.
    await seedOpenAccount(OTHER_UID);
    await seedBlock(OWNER_UID, OTHER_UID);
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "following", OWNER_UID, "users", OTHER_UID), {
        followedAt: Timestamp.now(),
      })
    );
  });

  it("an ordinary follow between unblocked users still works", async () => {
    /* Guards the guard. A rule that denied every follow would satisfy both
       assertions above and silently break the entire social graph. To
       someone who accepts every follower; the rest wait to be accepted
       (firestore.followRequests.rules.test.ts). */
    await seedOpenAccount(OTHER_UID);
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, "following", OWNER_UID, "users", OTHER_UID), {
        followedAt: Timestamp.now(),
      })
    );
    await assertSucceeds(
      setDoc(doc(ownerDb, "followers", OTHER_UID, "users", OWNER_UID), {
        followedAt: Timestamp.now(),
      })
    );
  });

  it("UNfollowing still works across a block", async () => {
    /* Delete stays unconditional on purpose: a user must always be able to
       unwind an edge that predates the block, or blocking someone you follow
       leaves you unable to stop following them. */
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "following", OWNER_UID, "users", OTHER_UID),
        { createdAt: serverTimestamp() }
      );
    });
    await seedBlock(OWNER_UID, OTHER_UID);
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      deleteDoc(doc(ownerDb, "following", OWNER_UID, "users", OTHER_UID))
    );
  });

  /* OTHER follows OWNER, then OWNER blocks OTHER. The two docs of OTHER's
     follow belong to OTHER, so the rules refused OWNER's deletes and the
     follow survived the block, with OTHER still in followers/OWNER, the
     list that opens OWNER's followers-only posts. */
  async function seedFollow(follower: string, followed: string) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "following", follower, "users", followed), {
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, "followers", followed, "users", follower), {
        createdAt: serverTimestamp(),
      });
    });
  }

  it("a blocker removes the blocked person's follow of them, both docs", async () => {
    await seedFollow(OTHER_UID, OWNER_UID);
    await seedBlock(OWNER_UID, OTHER_UID);
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      deleteDoc(doc(ownerDb, "followers", OWNER_UID, "users", OTHER_UID))
    );
    await assertSucceeds(
      deleteDoc(doc(ownerDb, "following", OTHER_UID, "users", OWNER_UID))
    );
  });

  it("without a block, nobody removes someone else's follow", async () => {
    // Anchor for the case above: the block is what allows it.
    await seedFollow(OTHER_UID, OWNER_UID);
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      deleteDoc(doc(ownerDb, "followers", OWNER_UID, "users", OTHER_UID))
    );
    await assertFails(
      deleteDoc(doc(ownerDb, "following", OTHER_UID, "users", OWNER_UID))
    );
    // Nor may a third party remove it, block or not.
    await seedBlock(OWNER_UID, OTHER_UID);
    const strangerDb = env.authenticatedContext("stranger-uid").firestore();
    await assertFails(
      deleteDoc(doc(strangerDb, "followers", OWNER_UID, "users", OTHER_UID))
    );
  });
});

/**
 * Tombstone-freeze packet (2026-07-12) — a COMPLETED deletion is
 * irreversible. After deleteMyAccount finishes, the accountDeletionRequests
 * status is 'completed' (non-active, so isDeleting() is false) but a live
 * deletedAccounts/{uid} tombstone remains. An already-issued ID token can
 * still authenticate for up to ~1h; isWriteFrozen() must keep every
 * client-authored write surface frozen for the tombstone's life. This
 * suite proves the rule-layer half of that boundary.
 */
suite("firestore.rules — tombstone freeze (completed deletion)", () => {
  let env: RulesTestEnvironment;
  const ALICE = "alice-tombstoned";
  const BOB = "bob-live";

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
    // Alice's deletion COMPLETED: non-active status + a live tombstone.
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "accountDeletionRequests", ALICE), {
        uid: ALICE,
        status: "completed",
        operationId: "op-completed",
      });
      await setDoc(doc(db, "deletedAccounts", ALICE), {
        uid: ALICE,
        expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
      });
      // A known space so join/post rules reach the freeze conjunct.
      await setDoc(doc(db, "spaces", "runners", "members", BOB), {
        joinedAt: serverTimestamp(),
      });
    });
  });

  const aliceDb = () => env.authenticatedContext(ALICE, VERIFIED).firestore();

  it("create users/alice FAILS (data-recreation vector)", async () => {
    await assertFails(
      setDoc(doc(aliceDb(), "users", ALICE), {
        uid: ALICE,
        subscriptionTier: "free",
        createdAt: serverTimestamp(),
      })
    );
  });

  it("create a workout under a tombstoned account FAILS", async () => {
    await assertFails(
      setDoc(doc(aliceDb(), "users", ALICE, "workouts", "w1"), {
        createdAt: serverTimestamp(),
      })
    );
  });

  it("delete users/alice FAILS (self-delete is never the executor)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", ALICE), { uid: ALICE });
    });
    await assertFails(deleteDoc(doc(aliceDb(), "users", ALICE)));
  });

  it("create an activity authored by a tombstoned account FAILS", async () => {
    await assertFails(
      setDoc(doc(aliceDb(), "activities", "a1"), {
        authorId: ALICE,
        authorName: "Alice",
        type: "run",
        visibility: "private",
        requestedVisibility: "public",
        createdAt: serverTimestamp(),
        kudosCount: 0,
        commentCount: 0,
      })
    );
  });

  it("delete an activity authored by a tombstoned account FAILS", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "activities", "a1"), {
        authorId: ALICE,
        authorName: "Alice",
        type: "run",
        visibility: "public",
        createdAt: serverTimestamp(),
        kudosCount: 0,
        commentCount: 0,
      });
    });
    await assertFails(deleteDoc(doc(aliceDb(), "activities", "a1")));
  });

  it("join a challenge (participant create) FAILS", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "challenges", "weekly-x"), {
        name: "W",
      });
    });
    await assertFails(
      setDoc(doc(aliceDb(), "challenges", "weekly-x", "participants", ALICE), {
        currentValue: 0,
        tierAchieved: null,
        joinedAt: serverTimestamp(),
      })
    );
  });

  it("join a Community Space FAILS", async () => {
    await assertFails(
      setDoc(doc(aliceDb(), "spaces", "runners", "members", ALICE), {
        joinedAt: serverTimestamp(),
      })
    );
  });

  it("create a Space post FAILS (even as an existing member — freeze is the blocker)", async () => {
    // Seed alice's membership so the post-create rule reaches its freeze
    // conjunct rather than failing earlier on the membership check.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "spaces", "runners", "members", ALICE),
        {
          joinedAt: serverTimestamp(),
        }
      );
    });
    await assertFails(
      setDoc(doc(aliceDb(), "spaces", "runners", "posts", "p1"), {
        authorId: ALICE,
        authorName: "Alice",
        body: "hi",
        createdAt: serverTimestamp(),
        likeCount: 0,
        commentCount: 0,
      })
    );
  });

  it("create a follow relationship FAILS", async () => {
    // Bob accepts everyone, so the tombstone is what refuses it.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", BOB), {
        approveFollowers: false,
      });
    });
    await assertFails(
      setDoc(doc(aliceDb(), "following", ALICE, "users", BOB), {
        followedAt: Timestamp.now(),
      })
    );
  });

  it("create a group FAILS", async () => {
    await assertFails(
      setDoc(doc(aliceDb(), "groups", "crew1"), {
        createdBy: ALICE,
        name: "Crew",
      })
    );
  });

  it("cannot read its own deletedAccounts tombstone", async () => {
    await assertFails(getDoc(doc(aliceDb(), "deletedAccounts", ALICE)));
  });

  // ── Control: a live (non-tombstoned) account is unaffected ──
  it("a live account (bob) CAN create a workout", async () => {
    await assertSucceeds(
      setDoc(
        doc(
          env.authenticatedContext(BOB).firestore(),
          "users",
          BOB,
          "workouts",
          "w1"
        ),
        {
          createdAt: serverTimestamp(),
        }
      )
    );
  });

  it("a live account (bob) CAN create their own user doc", async () => {
    await assertSucceeds(
      setDoc(doc(env.authenticatedContext(BOB).firestore(), "users", BOB), {
        uid: BOB,
        subscriptionTier: "free",
        createdAt: serverTimestamp(),
      })
    );
  });
});

suite("firestore.rules — R1A operational collections", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  it("owner reads their own accountDeletionRequests doc — succeeds (UI needs it)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accountDeletionRequests", OWNER_UID), {
        uid: OWNER_UID,
        status: "running",
        leaseGeneration: 1,
      });
    });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      getDoc(doc(ownerDb, "accountDeletionRequests", OWNER_UID))
    );
  });

  it("non-owner reads someone else's accountDeletionRequests doc — fails", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accountDeletionRequests", OWNER_UID), {
        uid: OWNER_UID,
        status: "running",
      });
    });
    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      getDoc(doc(otherDb, "accountDeletionRequests", OWNER_UID))
    );
  });

  it("client cannot write to accountDeletionRequests — server-only", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "accountDeletionRequests", OWNER_UID), {
        uid: OWNER_UID,
        status: "running",
      })
    );
  });

  it("client cannot read or write deletedAccounts tombstone", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(getDoc(doc(ownerDb, "deletedAccounts", OWNER_UID)));
    await assertFails(
      setDoc(doc(ownerDb, "deletedAccounts", OWNER_UID), { uid: OWNER_UID })
    );
  });

  it("client cannot read or write deletedBillingIdentities", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      getDoc(doc(ownerDb, "deletedBillingIdentities", "some-hash"))
    );
    await assertFails(
      setDoc(doc(ownerDb, "deletedBillingIdentities", "some-hash"), {
        provider: "apple",
      })
    );
  });

  it("client cannot read or write paymentEventsPostDeletion", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(getDoc(doc(ownerDb, "paymentEventsPostDeletion", "ev1")));
    await assertFails(
      setDoc(doc(ownerDb, "paymentEventsPostDeletion", "ev1"), {
        provider: "apple",
      })
    );
  });
});

// ========================================
// /activities — 2026-05-26 audit findings #1 + #7 + #11
//
// Pinned-by-test invariants:
//   - Reads are visibility-aware: public open, private owner-only,
//     followers-only requires actual follower relation.
//   - Creates enforce strict field allowlist + enum checks + numeric
//     bounds + payload-size caps.
//   - Valid activity creation still works (regression guard for the
//     production `postActivity` shape).
// ========================================

const FOLLOWER_UID = "follower-uid";
const STRANGER_UID = "stranger-uid";

/** A post as it stands after the server has given it an audience. */
function makeStoredActivity(overrides: Record<string, unknown> = {}) {
  return {
    authorId: OWNER_UID,
    authorName: "Owner",
    type: "run",
    visibility: "public",
    createdAt: serverTimestamp(),
    kudosCount: 0,
    commentCount: 0,
    ...overrides,
  };
}

/** What postActivity writes: private, asking for a public audience. */
function makeValidActivity(overrides: Record<string, unknown> = {}) {
  return {
    ...makeStoredActivity(),
    visibility: "private",
    requestedVisibility: "public",
    ...overrides,
  };
}

suite("firestore.rules — /activities visibility-aware reads (audit #1)", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  // Helper to seed an activity + a follower relation via the
  // rules-disabled admin bypass.
  async function seed({
    activityId,
    visibility,
    follower,
  }: {
    activityId: string;
    visibility: "public" | "followers" | "private";
    follower?: string;
  }) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "activities", activityId), {
        ...makeStoredActivity({ visibility }),
        createdAt: new Date(),
      });
      if (follower) {
        await setDoc(doc(db, "followers", OWNER_UID, "users", follower), {
          followedAt: new Date(),
        });
      }
    });
  }

  it("public activity — readable by any authed user", async () => {
    await seed({ activityId: "pub-1", visibility: "public" });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    await assertSucceeds(getDoc(doc(strangerDb, "activities", "pub-1")));
  });

  it("private activity — NOT readable by another user (THE audit #1 fix)", async () => {
    await seed({ activityId: "priv-1", visibility: "private" });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    await assertFails(getDoc(doc(strangerDb, "activities", "priv-1")));
  });

  it("private activity — readable by the owner", async () => {
    await seed({ activityId: "priv-2", visibility: "private" });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(getDoc(doc(ownerDb, "activities", "priv-2")));
  });

  it("followers-only activity — readable by a valid follower", async () => {
    await seed({
      activityId: "fol-1",
      visibility: "followers",
      follower: FOLLOWER_UID,
    });
    const followerDb = env.authenticatedContext(FOLLOWER_UID).firestore();
    await assertSucceeds(getDoc(doc(followerDb, "activities", "fol-1")));
  });

  it("followers-only activity — NOT readable by a non-follower", async () => {
    await seed({
      activityId: "fol-2",
      visibility: "followers",
      follower: FOLLOWER_UID,
    });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    await assertFails(getDoc(doc(strangerDb, "activities", "fol-2")));
  });

  it("followers-only activity — NOT readable by a follower after a block, either way", async () => {
    // The follow edge outlived blocks made before blockUser could remove
    // it, so the read checks the block itself.
    await seed({
      activityId: "fol-blocked",
      visibility: "followers",
      follower: FOLLOWER_UID,
    });
    const followerDb = env.authenticatedContext(FOLLOWER_UID).firestore();
    await assertSucceeds(getDoc(doc(followerDb, "activities", "fol-blocked")));
    for (const [blocker, blocked] of [
      [OWNER_UID, FOLLOWER_UID],
      [FOLLOWER_UID, OWNER_UID],
    ]) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "blocks", blocker, "users", blocked),
          {
            blockedAt: serverTimestamp(),
          }
        );
      });
      await assertFails(getDoc(doc(followerDb, "activities", "fol-blocked")));
      await env.withSecurityRulesDisabled(async (ctx) => {
        await deleteDoc(
          doc(ctx.firestore(), "blocks", blocker, "users", blocked)
        );
      });
    }
  });

  it("followers-only activity — readable by the owner", async () => {
    await seed({ activityId: "fol-3", visibility: "followers" });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(getDoc(doc(ownerDb, "activities", "fol-3")));
  });

  /* A profile lists its person's posts with a query, and rules are not
     filters: a query is refused whole unless every post it could return
     is readable. Asking for public AND followers-only posts at once is
     therefore refused for anyone who does not follow them, which is the
     usual reason to open a profile (from Explore, deciding whether to
     follow). The profile page asked exactly that, and every profile a
     non-follower opened said "No public activities yet". It now asks
     for public posts on their own, and for followers-only posts in a
     second query that only a follower's succeeds. */
  function postsBy(db: Firestore, visibility: string | string[]) {
    return getDocs(
      query(
        collection(db, "activities"),
        where("authorId", "==", OWNER_UID),
        Array.isArray(visibility)
          ? where("visibility", "in", visibility)
          : where("visibility", "==", visibility),
        orderBy("createdAt", "desc"),
        limit(20)
      )
    );
  }

  it("profile: a non-follower may list a person's public posts", async () => {
    await seed({ activityId: "pub-q", visibility: "public" });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    await assertSucceeds(postsBy(strangerDb, "public"));
  });

  it("profile: a non-follower asking for public and followers-only posts together is refused", async () => {
    await seed({ activityId: "pub-q2", visibility: "public" });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    await assertFails(postsBy(strangerDb, ["public", "followers"]));
    await assertFails(postsBy(strangerDb, "followers"));
  });

  it("profile: a follower may list followers-only posts", async () => {
    await seed({
      activityId: "fol-q",
      visibility: "followers",
      follower: FOLLOWER_UID,
    });
    const followerDb = env.authenticatedContext(FOLLOWER_UID).firestore();
    await assertSucceeds(postsBy(followerDb, "followers"));
    await assertSucceeds(postsBy(followerDb, ["public", "followers"]));
  });

  it("profile: a stranger sees the public post, follows, and on reopening sees the followers-only one too", async () => {
    /* One visit from Explore, in the page's order: the two queries
       profilePostVisibilities(false) names, the follow written as
       followUser writes it, then the same two queries again. The owner
       accepts every follower (approveFollowers false); otherwise the
       follow is a request until accepted. */
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", OWNER_UID), {
        approveFollowers: false,
      });
    });
    await seed({ activityId: "pub-v", visibility: "public" });
    await seed({ activityId: "fol-v", visibility: "followers" });
    const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
    const shown = async (visibility: string) =>
      (await postsBy(strangerDb, visibility)).docs.map((d) => d.id);

    expect(await shown("public")).toEqual(["pub-v"]);
    await assertFails(postsBy(strangerDb, "followers"));

    const followedAt = Timestamp.now();
    await assertSucceeds(
      setDoc(doc(strangerDb, "following", STRANGER_UID, "users", OWNER_UID), {
        followedAt,
      })
    );
    await assertSucceeds(
      setDoc(doc(strangerDb, "followers", OWNER_UID, "users", STRANGER_UID), {
        followedAt,
      })
    );

    expect(await shown("public")).toEqual(["pub-v"]);
    expect(await shown("followers")).toEqual(["fol-v"]);
  });
});

suite(
  "firestore.rules — /activities create schema + payload limits (audit #7 + #11)",
  () => {
    let env: RulesTestEnvironment;

    beforeAll(async () => {
      const [host, portStr] = (EMULATOR_HOST || "").split(":");
      env = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: {
          rules: readFileSync("firestore.rules", "utf8"),
          host,
          port: Number(portStr),
        },
      });
    });

    afterAll(async () => {
      await env?.cleanup();
    });

    beforeEach(async () => {
      await env.clearFirestore();
    });

    it("valid activity (mandatory fields only) creates successfully", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(doc(ownerDb, "activities", "valid-min"), makeValidActivity())
      );
    });

    it("valid activity with full populated shape creates successfully (regression guard for postActivity)", async () => {
      // Mirror what src/lib/socialApi.ts postActivity writes for a
      // typical workout post. If the rule allowlist drifts from the
      // client shape, this test catches it.
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "valid-full"),
          makeValidActivity({
            type: "workout",
            requestedVisibility: "followers",
            authorPhotoURL:
              "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2Fowner-uid%2Ffoo.jpg",
            workoutName: "Push day",
            exerciseCount: 6,
            totalVolume: 5400,
            duration: 3600,
            muscleGroups: ["chest", "triceps", "shoulders"],
            prHit: true,
            prExercise: "Bench press",
            prWeight: 90,
            prCount: 1,
            challengeMilestone: "Week 3 complete",
            badgeEarned: "consistency-7",
            caption: "Felt strong today",
          })
        )
      );
    });

    /* The share sheets' optional note. Every sheet sends one when it is
       typed, and every captioned post was refused until 'caption' joined
       the field list: no test here sent one. activityPostFields.cross
       .test.ts now holds the list to postActivity's type. */
    it("a captioned run post creates", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "captioned-run"),
          makeValidActivity({
            type: "run",
            runName: "Morning run",
            activityTitle: "Morning run",
            distance: 5000,
            duration: 1500,
            avgPace: 300,
            caption: "Legs felt fresh",
          })
        )
      );
    });

    it("a caption at the share sheets' limit creates; one character more is refused", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "caption-at-cap"),
          makeValidActivity({ caption: "a".repeat(CAPTION_MAX) })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "caption-over-cap"),
          makeValidActivity({ caption: "a".repeat(CAPTION_MAX + 1) })
        )
      );
    });

    it("counts a caption in the units the share sheets cut it in", async () => {
      // The sheets cut with String.slice, in UTF-16 code units, and so
      // does the rules' size(). A full box of emoji (two units each) or
      // of CJK (three bytes each in UTF-8) must still post.
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const emoji = "\u{1F3C3}".repeat(CAPTION_MAX / 2);
      const cjk = "\u6F22".repeat(CAPTION_MAX);
      expect(emoji.length).toBe(CAPTION_MAX);
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "caption-emoji"),
          makeValidActivity({ caption: emoji })
        )
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "caption-cjk"),
          makeValidActivity({ caption: cjk })
        )
      );
    });

    it("a caption that is not a string is refused", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "caption-number"),
          makeValidActivity({ caption: 42 })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "caption-list"),
          makeValidActivity({ caption: ["Felt strong"] })
        )
      );
    });

    it("authorId mismatch — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-author"),
          makeValidActivity({ authorId: STRANGER_UID })
        )
      );
    });

    it("invalid visibility enum value — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-vis"),
          makeValidActivity({ visibility: "world" })
        )
      );
    });

    it("invalid type enum value — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-type"),
          makeValidActivity({ type: "meal" })
        )
      );
    });

    it("a createdAt that is not the server's time — rejected", async () => {
      /* Discover orders by createdAt, and the rule checked only that it was
         a timestamp: a post dated 2099 sat at the top of everyone's Discover
         for good. postActivity sends serverTimestamp(), which the valid
         cases above use. */
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      for (const [id, createdAt] of [
        ["future-post", Timestamp.fromDate(new Date("2099-01-01T00:00:00Z"))],
        ["past-post", Timestamp.fromDate(new Date("2020-01-01T00:00:00Z"))],
        ["client-now-post", Timestamp.now()],
      ] as const) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", id),
            makeValidActivity({ createdAt })
          )
        );
      }
    });

    it("non-zero initial kudosCount — rejected (counter-forgery on create)", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-kudos"),
          makeValidActivity({ kudosCount: 99999 })
        )
      );
    });

    it("unknown field — rejected (fail-closed allowlist)", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-extra"),
          makeValidActivity({ secretAdminFlag: true })
        )
      );
    });

    it("oversized routePreview (>100 points) — rejected (audit #11)", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      // 101 entries — one over the cap. A run's post carries 20.
      const bigRoute = Array.from({ length: 101 }, (_, i) => ({
        lat: 51 + i * 0.00001,
        lon: -1 + i * 0.00001,
      }));
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-route"),
          makeValidActivity({ routePreview: bigRoute })
        )
      );
    });

    it("routePreview at the cap (100 points) — accepted", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const cappedRoute = Array.from({ length: 100 }, (_, i) => ({
        lat: 51 + i * 0.00001,
        lon: -1 + i * 0.00001,
        breakBefore: i === 50,
      }));
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "ok-route"),
          makeValidActivity({ routePreview: cappedRoute })
        )
      );
    });

    it("oversized exercises array (>50) — rejected; 50 rows as liftPost builds them — accepted", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const row = (i: number) => ({
        name: `Exercise ${i}`,
        exerciseId: `exercise-${i}`,
        summary: "3×10×60 kg",
        setCount: 3,
        targetReps: 10,
        targetWeightKg: 60,
      });
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-ex"),
          makeValidActivity({
            type: "workout",
            exercises: Array.from({ length: 51 }, (_, i) => row(i)),
          })
        )
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "ok-ex"),
          makeValidActivity({
            type: "workout",
            exercises: Array.from({ length: 50 }, (_, i) => row(i)),
          })
        )
      );
    });

    /* A circuit (Circ1): a workout post's rounds, interval and moves.
       Each refusal has a twin that creates, so the rule refuses the one
       thing wrong and not the field. */
    describe("circuit (Circ1)", () => {
      const CIRCUIT = {
        rounds: 4,
        workSeconds: 40,
        restSeconds: 20,
        moves: [
          "bodyweight-squat",
          "push-ups",
          "glute-bridge",
          "plank",
          "mountain-climbers",
        ],
      };
      const post = (id: string, fields: Record<string, unknown>) =>
        setDoc(
          doc(
            env.authenticatedContext(OWNER_UID, VERIFIED).firestore(),
            "activities",
            id
          ),
          makeValidActivity({
            type: "workout",
            workoutName: "20-minute circuit",
            activityTitle: "20-minute circuit",
            exerciseCount: 5,
            duration: 1180,
            ...fields,
          })
        );

      it("a workout post carries its circuit", async () => {
        await assertSucceeds(post("circuit-ok", { circuit: CIRCUIT }));
        await assertSucceeds(
          post("circuit-none-done", { circuit: { ...CIRCUIT, rounds: 0 } })
        );
      });

      it("refuses one on a run's post; a workout's creates", async () => {
        await assertFails(
          post("circuit-run", { type: "run", circuit: CIRCUIT })
        );
        await assertSucceeds(post("circuit-workout", { circuit: CIRCUIT }));
      });

      it("refuses a field too many and a field missing", async () => {
        await assertFails(
          post("circuit-extra", { circuit: { ...CIRCUIT, level: 2 } })
        );
        const { moves: _moves, ...noMoves } = CIRCUIT;
        await assertFails(post("circuit-short", { circuit: noMoves }));
      });

      it("refuses figures that are not whole or out of range", async () => {
        await assertFails(
          post("circuit-half", { circuit: { ...CIRCUIT, rounds: 2.5 } })
        );
        await assertFails(
          post("circuit-many", { circuit: { ...CIRCUIT, rounds: 51 } })
        );
        await assertFails(
          post("circuit-nowork", { circuit: { ...CIRCUIT, workSeconds: 0 } })
        );
        await assertFails(
          post("circuit-rest", { circuit: { ...CIRCUIT, restSeconds: -1 } })
        );
        await assertSucceeds(
          post("circuit-edge", {
            circuit: { ...CIRCUIT, rounds: 50, workSeconds: 600 },
          })
        );
      });

      it("refuses moves that are not 1 to 12 of them", async () => {
        await assertFails(
          post("circuit-thirteen", {
            circuit: { ...CIRCUIT, moves: Array(13).fill("plank") },
          })
        );
        await assertFails(
          post("circuit-nomoves", { circuit: { ...CIRCUIT, moves: [] } })
        );
        await assertFails(
          post("circuit-notalist", { circuit: { ...CIRCUIT, moves: "plank" } })
        );
        await assertSucceeds(
          post("circuit-twelve", {
            circuit: { ...CIRCUIT, moves: Array(12).fill("plank") },
          })
        );
      });

      /* Each move is an exercise id, checked slot by slot: a move is never
         a map, a number or typed words, wherever it sits in the round. */
      it("refuses a move that is not an exercise id, in any slot", async () => {
        const notIds: [string, unknown][] = [
          ["map", { name: "Plank" }],
          ["number", 7],
          ["words", "DM me"],
          ["sentence", "great session, link in bio"],
          ["empty", ""],
          ["long", "x".repeat(61)],
        ];
        const twelve = Array(12).fill("plank");
        for (const [what, move] of notIds)
          for (const slot of [0, 4, 11]) {
            const moves = [...twelve];
            moves[slot] = move;
            await assertFails(
              post(`circuit-${what}-${slot}`, {
                circuit: { ...CIRCUIT, moves },
              })
            );
          }
        // The twin: an id in each of those slots creates.
        const ids = [...twelve];
        ids[0] = "bodyweight-squat";
        ids[4] = "single-leg-calf-raise";
        ids[11] = "x".repeat(60);
        await assertSucceeds(
          post("circuit-ids", { circuit: { ...CIRCUIT, moves: ids } })
        );
      }, 30_000);
    });

    /* Moments (Soc15): a kind and its numbers, never typed text. Each
       refusal below has a twin that creates, so the rule refuses the one
       thing wrong with it and not the field. activityPostFields.cross
       .test.ts holds the rule's lists to src/lib/postMoments.ts. */
    describe("moments (Soc15)", () => {
      const EVERY_KIND = [
        { kind: "pr", exercise: "Bench Press", weightKg: 92.5, reps: 5 },
        { kind: "longestRun", meters: 21345.6 },
        { kind: "firstDistance", meters: 21097 },
        { kind: "fastestEffort", meters: 5000, seconds: 1361.4 },
        { kind: "streak", days: 30 },
        { kind: "planWeek", week: 4, weeks: 12 },
        { kind: "planComplete" },
        { kind: "firstSession" },
      ];
      const post = (id: string, moments: unknown) =>
        setDoc(
          doc(
            env.authenticatedContext(OWNER_UID, VERIFIED).firestore(),
            "activities",
            id
          ),
          makeValidActivity({ moments })
        );

      it("a post carries up to three moments of every kind", async () => {
        for (let i = 0; i < EVERY_KIND.length; i += 3) {
          await assertSucceeds(
            post(`moments-${i}`, EVERY_KIND.slice(i, i + 3))
          );
        }
        await assertSucceeds(post("moments-none", []));
      });

      it("a fourth moment is refused; three create", async () => {
        const four = EVERY_KIND.slice(0, 4);
        await assertFails(post("moments-four", four));
        await assertSucceeds(post("moments-three", four.slice(0, 3)));
      });

      it("refuses a moment that is not a list of maps", async () => {
        await assertFails(post("moments-map", { kind: "firstSession" }));
        await assertFails(post("moments-text", ["New PR"]));
        await assertFails(post("moments-null", [null]));
      });

      it("refuses a kind it does not know, a key too many and a key missing", async () => {
        await assertFails(post("moment-kind", [{ kind: "localLegend" }]));
        await assertFails(post("moment-nokind", [{ days: 30 }]));
        await assertFails(
          post("moment-extra", [{ kind: "streak", days: 30, note: "nice" }])
        );
        await assertFails(
          post("moment-missing", [{ kind: "pr", exercise: "Squat", reps: 5 }])
        );
        await assertFails(
          post("moment-extra-bare", [{ kind: "firstSession", text: "hi" }])
        );
        await assertSucceeds(post("moment-ok", [{ kind: "streak", days: 30 }]));
      });

      it("checks every index, not only the first", async () => {
        const bad = { kind: "streak", days: 8 };
        const good = { kind: "firstSession" };
        await assertFails(post("moment-bad-2nd", [good, bad]));
        await assertFails(post("moment-bad-3rd", [good, good, bad]));
        await assertSucceeds(post("moment-good-3", [good, good, good]));
      });

      it("holds a PR's exercise to 1–60 characters and its numbers to a set", async () => {
        const pr = (over: Record<string, unknown>) => [
          { kind: "pr", exercise: "Squat", weightKg: 100, reps: 5, ...over },
        ];
        await assertSucceeds(post("pr-60", pr({ exercise: "e".repeat(60) })));
        await assertFails(post("pr-61", pr({ exercise: "e".repeat(61) })));
        await assertFails(post("pr-empty", pr({ exercise: "" })));
        await assertFails(post("pr-number-name", pr({ exercise: 7 })));
        await assertFails(post("pr-zero-kg", pr({ weightKg: 0 })));
        await assertFails(post("pr-heavy", pr({ weightKg: 1000.5 })));
        await assertFails(post("pr-zero-reps", pr({ reps: 0 })));
        await assertFails(post("pr-half-rep", pr({ reps: 5.5 })));
        await assertFails(post("pr-text-reps", pr({ reps: "5" })));
      });

      it("holds the run moments to their distances and times", async () => {
        await assertFails(
          post("first-7k", [{ kind: "firstDistance", meters: 7000 }])
        );
        await assertSucceeds(
          post("first-marathon", [{ kind: "firstDistance", meters: 42195 }])
        );
        await assertFails(
          post("fast-half", [
            { kind: "fastestEffort", meters: 21097, seconds: 5400 },
          ])
        );
        await assertFails(
          post("fast-zero", [
            { kind: "fastestEffort", meters: 1000, seconds: 0 },
          ])
        );
        await assertFails(
          post("longest-zero", [{ kind: "longestRun", meters: 0 }])
        );
        await assertFails(
          post("longest-far", [{ kind: "longestRun", meters: 500001 }])
        );
      });

      it("holds a streak to its milestones and a plan's week inside the plan", async () => {
        await assertFails(post("streak-8", [{ kind: "streak", days: 8 }]));
        await assertSucceeds(
          post("streak-365", [{ kind: "streak", days: 365 }])
        );
        await assertFails(
          post("week-past", [{ kind: "planWeek", week: 13, weeks: 12 }])
        );
        await assertFails(
          post("week-zero", [{ kind: "planWeek", week: 0, weeks: 12 }])
        );
        await assertFails(
          post("week-long", [{ kind: "planWeek", week: 1, weeks: 105 }])
        );
        await assertSucceeds(
          post("week-last", [{ kind: "planWeek", week: 12, weeks: 12 }])
        );
      });
    });

    it("each field holds its own type; a list cannot stand in for a name", async () => {
      // A list of strings passed the old size() caps, since a list has a
      // size too: 200 items of anything as a "name".
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const bigList = Array.from({ length: 10 }, () => "x".repeat(1000));
      for (const [i, overrides] of [
        { workoutName: bigList },
        { runName: bigList },
        { activityTitle: bigList },
        { prExercise: bigList },
        { challengeMilestone: bigList },
        { badgeEarned: bigList },
        { prHit: "x".repeat(1000) },
        { distance: "5000" },
        { duration: "1800" },
        { elevationGain: "40" },
        { calories: "300" },
        { totalVolume: "5000" },
        { exerciseCount: "5" },
        { prWeight: "90" },
        { prCount: "1" },
        { routePreview: { a: 1 } },
        { exercises: "Bench press" },
        { muscleGroups: "chest" },
      ].entries()) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", `bad-type-${i}`),
            makeValidActivity(overrides)
          )
        );
      }
    }, 30_000);

    it("muscle groups are short strings: 600 characters in all", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "mg-at-cap"),
          makeValidActivity({
            muscleGroups: Array.from({ length: 20 }, () => "x".repeat(30)),
          })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "mg-past-cap"),
          makeValidActivity({
            muscleGroups: [
              ...Array.from({ length: 19 }, () => "x".repeat(30)),
              "x".repeat(31),
            ],
          })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "mg-not-strings"),
          makeValidActivity({ muscleGroups: [{ name: "x".repeat(9000) }] })
        )
      );
    });

    it("oversized muscleGroups array (>20) — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const bigMuscles = Array.from({ length: 21 }, (_, i) => `group${i}`);
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-mg"),
          makeValidActivity({ muscleGroups: bigMuscles })
        )
      );
    });

    it("oversized workoutName (>200 chars) — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const longName = "x".repeat(201);
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-name"),
          makeValidActivity({ workoutName: longName })
        )
      );
    });

    it("negative distance — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-dist-neg"),
          makeValidActivity({ distance: -100 })
        )
      );
    });

    it("absurd distance (>500km) — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-dist-huge"),
          makeValidActivity({ distance: 999999999 })
        )
      );
    });

    it("avgPace is seconds a kilometre, and no longer an older build's text (Compat1)", async () => {
      // A string was the one unbounded field on a post, then a pace's
      // length at most while older builds posted "5:34"; now none.
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "pace-number"),
          makeValidActivity({ avgPace: 334.5 })
        )
      );
      for (const [i, avgPace] of [
        "5:34 /km",
        "5:34",
        "x".repeat(17),
        "x".repeat(1_000_000),
        ["5:34"],
        { pace: 334 },
        true,
      ].entries()) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", `pace-bad-${i}`),
            makeValidActivity({ avgPace })
          )
        );
      }
    }, 30_000);

    it("duration > 24h — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-dur"),
          makeValidActivity({ duration: 100000 })
        )
      );
    });

    it("blank authorName — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "bad-blank-name"),
          makeValidActivity({ authorName: "" })
        )
      );
    });

    it("authorName at the display-name limit — accepted; one past — rejected", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "name-at-limit"),
          makeValidActivity({ authorName: "a".repeat(DISPLAY_NAME_MAX) })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "name-past-limit"),
          makeValidActivity({ authorName: "a".repeat(DISPLAY_NAME_MAX + 1) })
        )
      );
    });

    // ── authorPhotoURL value gate ──────────────────────────────────────
    // Avatar.tsx loads this as <img src> on every feed viewer's device, so
    // an unconstrained value is a per-viewer tracking pixel. postActivity
    // omits the field when the author has no photo; when present it is
    // profile.photoURL, which only ever holds one of the allowed origins.
    describe("authorPhotoURL value gate", () => {
      it("accepts each origin the app can write, and no photo at all", async () => {
        const ownerDb = env
          .authenticatedContext(OWNER_UID, VERIFIED)
          .firestore();
        for (const [i, authorPhotoURL] of ALLOWED_PHOTO_URLS.entries()) {
          await assertSucceeds(
            setDoc(
              doc(ownerDb, "activities", `photo-ok-${i}`),
              makeValidActivity({ authorPhotoURL })
            )
          );
        }
        await assertSucceeds(
          setDoc(
            doc(ownerDb, "activities", "photo-absent"),
            makeValidActivity()
          )
        );
      });

      it("rejects every other origin, scheme and size, and a non-string", async () => {
        const ownerDb = env
          .authenticatedContext(OWNER_UID, VERIFIED)
          .firestore();
        for (const [i, authorPhotoURL] of REJECTED_PHOTO_URLS.entries()) {
          await assertFails(
            setDoc(
              doc(ownerDb, "activities", `photo-bad-${i}`),
              makeValidActivity({ authorPhotoURL })
            )
          );
        }
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "photo-bad-type"),
            makeValidActivity({ authorPhotoURL: 42 })
          )
        );
      }, 30_000);

      it("accepts exactly 2048 chars on an allowed origin", async () => {
        // The 2049 rejection is in REJECTED_PHOTO_URLS; this is the other
        // side of the cap, so an off-by-one cannot reject a real URL.
        const ownerDb = env
          .authenticatedContext(OWNER_UID, VERIFIED)
          .firestore();
        await assertSucceeds(
          setDoc(
            doc(ownerDb, "activities", "photo-2048"),
            makeValidActivity({
              authorPhotoURL:
                PHOTO_URL_ORIGIN + "a".repeat(2048 - PHOTO_URL_ORIGIN.length),
            })
          )
        );
      });
    });

    describe("email verification gate — public content only", () => {
      // The rule reads the `email_verified` claim and nothing else about
      // the account: OAuth tokens carry it true, a password signup false
      // until the link is tapped. The paired positive keeps each refusal
      // honest — the same payload succeeds the moment the claim is true.
      const UNVERIFIED = { email_verified: false };

      it("email_verified false is refused; the identical payload with the claim true creates", async () => {
        await assertFails(
          setDoc(
            doc(
              env.authenticatedContext(OWNER_UID, UNVERIFIED).firestore(),
              "activities",
              "gate-false"
            ),
            makeValidActivity()
          )
        );
        await assertSucceeds(
          setDoc(
            doc(
              env.authenticatedContext(OWNER_UID, VERIFIED).firestore(),
              "activities",
              "gate-true"
            ),
            makeValidActivity()
          )
        );
      });

      it("a token with no email_verified claim at all is refused", async () => {
        await assertFails(
          setDoc(
            doc(
              env.authenticatedContext(OWNER_UID).firestore(),
              "activities",
              "gate-absent"
            ),
            makeValidActivity()
          )
        );
      });

      it("private logging is untouched — an unverified owner still writes users/{uid}/meals", async () => {
        const unverifiedDb = env
          .authenticatedContext(OWNER_UID, UNVERIFIED)
          .firestore();
        await assertSucceeds(
          setDoc(doc(unverifiedDb, "users", OWNER_UID, "meals", "m1"), {
            name: "Porridge",
            calories: 320,
            createdAt: serverTimestamp(),
          })
        );
      });
    });
  }
);

// ========================================
// /kudos + /comments + /groups counter-write DENIALS
// 2026-05-26 audit PR 2 (findings #2 + #5)
//
// Pre-PR-2 any authed user could:
//   - setDoc(kudos/{aid}/users/{uid})  → kudos forgery
//   - updateDoc(activities/{aid}, { kudosCount: 999999 })  → counter forgery
//   - updateDoc(groups/{cid}, { memberCount: 1000000 })  → crew count forgery
// Post-PR-2 those writes are server-only (via the callables in
// functions/index.js); these tests pin the deny-from-client contract.
// ========================================
suite(
  "firestore.rules — counter writes denied at client (audit #2 + #5)",
  () => {
    let env: RulesTestEnvironment;

    beforeAll(async () => {
      const [host, portStr] = (EMULATOR_HOST || "").split(":");
      env = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: {
          rules: readFileSync("firestore.rules", "utf8"),
          host,
          port: Number(portStr),
        },
      });
    });

    afterAll(async () => {
      await env?.cleanup();
    });

    beforeEach(async () => {
      await env.clearFirestore();
    });

    it("client cannot directly write kudos sub-doc (server-only)", async () => {
      // Seed an activity so the kudos-doc target is meaningful.
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "kudos", "A1", "users", OWNER_UID), {
          createdAt: new Date(),
        })
      );
    });

    it("client cannot directly delete kudos sub-doc (server-only)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
        await setDoc(doc(db, "kudos", "A1", "users", OWNER_UID), {
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        deleteDoc(doc(ownerDb, "kudos", "A1", "users", OWNER_UID))
      );
    });

    it("non-owner cannot write kudosCount/commentCount on an activity (audit #2 — counter forgery)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      // updateDoc not imported in this file; use setDoc with merge.
      await assertFails(
        setDoc(
          doc(strangerDb, "activities", "A1"),
          { kudosCount: 999999 },
          { merge: true }
        )
      );
      await assertFails(
        setDoc(
          doc(strangerDb, "activities", "A1"),
          { commentCount: -50 },
          { merge: true }
        )
      );
    });

    it("owner cannot write kudosCount/commentCount either (server-only)", async () => {
      // Defensive — even the activity owner has no business setting
      // these directly. The CFs are the only writer.
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "activities", "A1"),
          { kudosCount: 42 },
          { merge: true }
        )
      );
    });

    it("owner CAN still update visibility on their activity (regression guard)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "A1"),
          { visibility: "private" },
          { merge: true }
        )
      );
    });

    // A create is held to the three values; an update was not, so a post
    // could be given any string as its visibility.
    it("owner can change visibility only to one of the three values", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      for (const bad of ["everyone", "", 1, null]) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "A1"),
            { visibility: bad },
            { merge: true }
          )
        );
      }
      await assertSucceeds(
        setDoc(
          doc(ownerDb, "activities", "A1"),
          { visibility: "followers" },
          { merge: true }
        )
      );
    });

    // App Review 1.2: the word filter (onActivityCreated) and a moderator's
    // Hide content flag an activity and make it private. Its author must
    // not be able to make it public again.
    it("owner cannot make a flagged activity public or followers-only again", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity({ visibility: "private" }),
          flagged: true,
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      for (const visibility of ["public", "followers"]) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "A1"),
            { visibility },
            { merge: true }
          )
        );
      }
    });

    it("an unflagged private activity cannot be widened from the client", async () => {
      // Widening skipped the hold: the post was readable the moment the
      // write landed, and the word filter only ran afterwards.
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity({ visibility: "private" }),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      for (const visibility of ["public", "followers"]) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "A1"),
            { visibility },
            { merge: true }
          )
        );
      }
    });

    it("a create that is already public or followers-only is refused", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      for (const visibility of ["public", "followers"]) {
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", `shown-${visibility}`),
            makeStoredActivity({ visibility })
          )
        );
      }
      // Anchor: the held shape the app writes still lands.
      await assertSucceeds(
        setDoc(doc(ownerDb, "activities", "held-ok"), makeValidActivity())
      );
      // A private post that asks for no audience stays private.
      const { requestedVisibility: _asked, ...kept } = makeValidActivity();
      await assertSucceeds(
        setDoc(doc(ownerDb, "activities", "kept-private"), kept)
      );
    });

    // Soc15 call 5: a run post's map image, named by the author's app once
    // the post exists (src/lib/routeMapUpload.ts). Only this post's own two
    // images in this project's bucket, only on a post that shares a route.
    describe("a run post's map image (routeMap)", () => {
      const BUCKET =
        "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/";
      const mapUrl = (
        author: string,
        post: string,
        theme: string,
        bucket = BUCKET
      ) =>
        `${bucket}route-maps%2F${author}%2F${post}%2F${theme}.jpg?alt=media&token=t0k`;
      const ownMap = (post = "R1") => ({
        light: mapUrl(OWNER_UID, post, "light"),
        dark: mapUrl(OWNER_UID, post, "dark"),
      });
      const ROUTE = [
        { lat: 51.5, lon: -0.12 },
        { lat: 51.51, lon: -0.12 },
      ];

      async function seedRun(id: string, extra: Record<string, unknown> = {}) {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "activities", id), {
            ...makeStoredActivity({ routePreview: ROUTE }),
            createdAt: new Date(),
            ...extra,
          });
        });
      }
      const nameMap = (db: Firestore, id: string, routeMap: unknown) =>
        setDoc(doc(db, "activities", id), { routeMap }, { merge: true });

      it("the author can name their post's own two images", async () => {
        await seedRun("R1");
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertSucceeds(nameMap(ownerDb, "R1", ownMap()));
        // And name them again (a retry), still only its own.
        await assertSucceeds(nameMap(ownerDb, "R1", ownMap()));
        // Either bucket name the project's storage answers to.
        await assertSucceeds(
          nameMap(ownerDb, "R1", {
            light: mapUrl(
              OWNER_UID,
              "R1",
              "light",
              BUCKET.replace("firebasestorage.app", "appspot.com")
            ),
            dark: mapUrl(OWNER_UID, "R1", "dark"),
          })
        );
      });

      it("nobody else can name a map on it, a follower or a stranger", async () => {
        await seedRun("R1");
        const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
        await assertFails(nameMap(strangerDb, "R1", ownMap()));
        await assertFails(
          nameMap(strangerDb, "R1", {
            light: mapUrl(STRANGER_UID, "R1", "light"),
            dark: mapUrl(STRANGER_UID, "R1", "dark"),
          })
        );
      });

      it("takes no URL but this post's own image for each theme", async () => {
        await seedRun("R1");
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        const bad: [string, unknown][] = [
          // Someone else's map, or another of the author's posts' maps.
          [
            "another person's",
            {
              light: mapUrl(STRANGER_UID, "R1", "light"),
              dark: mapUrl(STRANGER_UID, "R1", "dark"),
            },
          ],
          ["another post's", ownMap("R2")],
          // The themes swapped, or one missing, or one more.
          ["swapped themes", { light: ownMap().dark, dark: ownMap().light }],
          ["one theme", { light: ownMap().light }],
          ["an extra key", { ...ownMap(), extra: ownMap().light }],
          // Another bucket, another host, another folder, plain http.
          [
            "another bucket",
            {
              light: mapUrl(
                OWNER_UID,
                "R1",
                "light",
                BUCKET.replace("adaptive-fitness-af8bb", "evil-project")
              ),
              dark: ownMap().dark,
            },
          ],
          [
            "a tracking pixel",
            { light: "https://evil.example/p.gif", dark: ownMap().dark },
          ],
          [
            "a space photo",
            {
              light: `${BUCKET}space-photos%2F${OWNER_UID}%2F1.jpg?alt=media`,
              dark: ownMap().dark,
            },
          ],
          [
            "http",
            {
              light: ownMap().light.replace("https://", "http://"),
              dark: ownMap().dark,
            },
          ],
          // A file other than the theme's JPEG in the right folder.
          [
            "a nested file",
            {
              light: `${BUCKET}route-maps%2F${OWNER_UID}%2FR1%2Fx%2Flight.jpg?alt=media`,
              dark: ownMap().dark,
            },
          ],
          [
            "too long",
            { light: ownMap().light + "x".repeat(2048), dark: ownMap().dark },
          ],
          ["not a map", "https://example.com"],
          ["null", null],
        ];
        for (const [, routeMap] of bad) {
          await assertFails(nameMap(ownerDb, "R1", routeMap));
        }
        // Anchor: the same write with its own map lands.
        await assertSucceeds(nameMap(ownerDb, "R1", ownMap()));
      });

      it("names no map on a post that shares no route", async () => {
        await seedRun("W1", { type: "workout", routePreview: [] });
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "activities", "W2"), {
            ...makeStoredActivity({ type: "workout" }),
            createdAt: new Date(),
          });
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(nameMap(ownerDb, "W1", ownMap("W1")));
        await assertFails(nameMap(ownerDb, "W2", ownMap("W2")));
      });

      it("changes nothing else in the same write, and is never taken off", async () => {
        await seedRun("R1");
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        // A map named together with any other change is refused whole.
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "R1"),
            { routeMap: ownMap(), visibility: "private" },
            { merge: true }
          )
        );
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "R1"),
            { routeMap: ownMap(), distance: 99999 },
            { merge: true }
          )
        );
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "R1"),
            { routeMap: ownMap(), kudosCount: 5 },
            { merge: true }
          )
        );
        // Anchor: the map alone lands.
        await assertSucceeds(nameMap(ownerDb, "R1", ownMap()));
        // Once named, it cannot be taken off.
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "R1"),
            { routeMap: deleteField() },
            { merge: true }
          )
        );
        // Visibility alone still changes with a map on the post.
        await assertSucceeds(
          setDoc(
            doc(ownerDb, "activities", "R1"),
            { visibility: "followers" },
            { merge: true }
          )
        );
      });

      it("a restricted account names a map on its private post only", async () => {
        await seedRun("PUB");
        await seedRun("PRIV", { visibility: "private" });
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "globalRestrictedUids", OWNER_UID),
            {
              restrictedAt: new Date(),
            }
          );
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(nameMap(ownerDb, "PUB", ownMap("PUB")));
        await assertSucceeds(nameMap(ownerDb, "PRIV", ownMap("PRIV")));
      });

      it("takes no map once the server has cut the post's route", async () => {
        await seedRun("R1", { routeMapOff: true });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(nameMap(ownerDb, "R1", ownMap()));
        // Nor may the author take the mark off, or change the route or what
        // it says of its ends, once it is posted.
        const post = doc(ownerDb, "activities", "R1");
        await assertFails(updateDoc(post, { routeMapOff: deleteField() }));
        await assertFails(updateDoc(post, { routePreview: ROUTE.slice(1) }));
        await assertFails(updateDoc(post, { routeEnds: "shown" }));
      });

      it("a create says of its route's ends that they are hidden or shown", async () => {
        const ownerDb = env
          .authenticatedContext(OWNER_UID, VERIFIED)
          .firestore();
        const create = (id: string, extra: Record<string, unknown>) =>
          setDoc(
            doc(ownerDb, "activities", id),
            makeValidActivity({ routePreview: ROUTE, ...extra })
          );
        await assertSucceeds(create("E1", { routeEnds: "hidden" }));
        await assertSucceeds(create("E2", { routeEnds: "shown" }));
        await assertFails(create("E3", { routeEnds: "maybe" }));
        await assertFails(create("E4", { routeEnds: { shown: true } }));
        // The server's own mark is not the author's to set.
        await assertFails(create("E5", { routeMapOff: true }));
      });

      it("a create may carry only the post's own map, of a route it shares", async () => {
        const ownerDb = env
          .authenticatedContext(OWNER_UID, VERIFIED)
          .firestore();
        await assertSucceeds(
          setDoc(
            doc(ownerDb, "activities", "C1"),
            makeValidActivity({ routePreview: ROUTE, routeMap: ownMap("C1") })
          )
        );
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "C2"),
            makeValidActivity({ routePreview: ROUTE, routeMap: ownMap("C1") })
          )
        );
        await assertFails(
          setDoc(
            doc(ownerDb, "activities", "C3"),
            makeValidActivity({ routeMap: ownMap("C3") })
          )
        );
      });
    });

    // Soc15 call 2: one to four photos on a shared session, named by the
    // author's app once each is uploaded beside the post and screened
    // (src/lib/postPhotoUpload.ts). Only this post's own uploads in this
    // project's bucket, never on a create, and never with another change.
    describe("a post's photos", () => {
      const BUCKET =
        "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/";
      const photoUrl = (
        author: string,
        post: string,
        id: string,
        bucket = BUCKET
      ) =>
        `${bucket}post-photos%2F${author}%2F${post}%2F${id}.jpg?alt=media&token=t0k`;
      const IDS = [
        "Aaaaaaaa1",
        "Bbbbbbbb2",
        "Cccccccc3",
        "Dddddddd4",
        "Eeeee5",
      ];
      const photo = (i: number, post = "P1", author = OWNER_UID) => ({
        id: IDS[i],
        url: photoUrl(author, post, IDS[i]),
        w: 1600,
        h: 1200,
      });
      const photos = (n: number, post = "P1") =>
        Array.from({ length: n }, (_, i) => photo(i, post));

      async function seedPost(id: string, extra: Record<string, unknown> = {}) {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "activities", id), {
            ...makeStoredActivity(),
            createdAt: new Date(),
            ...extra,
          });
        });
      }
      const verifiedOwner = () =>
        env.authenticatedContext(OWNER_UID, VERIFIED).firestore();
      const setPhotos = (db: Firestore, id: string, value: unknown) =>
        setDoc(doc(db, "activities", id), { photos: value }, { merge: true });

      it("the author can name one to four of their post's own photos, on a lift's post or a run's", async () => {
        await seedPost("P1");
        await seedPost("W1", { type: "workout" });
        const db = verifiedOwner();
        for (const n of [1, 2, 3, 4]) {
          await assertSucceeds(setPhotos(db, "P1", photos(n)));
        }
        await assertSucceeds(setPhotos(db, "W1", photos(2, "W1")));
        // Either bucket name the project's storage answers to.
        await assertSucceeds(
          setPhotos(db, "P1", [
            {
              ...photo(0),
              url: photoUrl(
                OWNER_UID,
                "P1",
                IDS[0],
                BUCKET.replace("firebasestorage.app", "appspot.com")
              ),
            },
          ])
        );
      });

      it("the author can take photos off, down to none, or the field away", async () => {
        await seedPost("P1", { photos: photos(4) });
        const db = verifiedOwner();
        await assertSucceeds(setPhotos(db, "P1", [photo(0), photo(2)]));
        await assertSucceeds(setPhotos(db, "P1", []));
        await seedPost("P2", { photos: photos(2, "P2") });
        await assertSucceeds(
          setDoc(
            doc(db, "activities", "P2"),
            { photos: deleteField() },
            { merge: true }
          )
        );
      });

      it("refuses a fifth photo", async () => {
        await seedPost("P1");
        const db = verifiedOwner();
        await assertFails(setPhotos(db, "P1", [...photos(4), photo(4)]));
        // Anchor: the same four alone land.
        await assertSucceeds(setPhotos(db, "P1", photos(4)));
      });

      it("takes no URL but this post's own upload of that photo, and no other shape", async () => {
        await seedPost("P1");
        const db = verifiedOwner();
        const one = photo(0);
        const bad: [string, unknown][] = [
          [
            "another person's",
            { ...one, url: photoUrl(STRANGER_UID, "P1", one.id) },
          ],
          [
            "another post's",
            { ...one, url: photoUrl(OWNER_UID, "P2", one.id) },
          ],
          ["another photo's", { ...one, url: photo(1).url }],
          [
            "another bucket",
            {
              ...one,
              url: photoUrl(
                OWNER_UID,
                "P1",
                one.id,
                BUCKET.replace("adaptive-fitness-af8bb", "evil-project")
              ),
            },
          ],
          ["a tracking pixel", { ...one, url: "https://evil.example/p.gif" }],
          [
            "a route map",
            {
              ...one,
              url: `${BUCKET}route-maps%2F${OWNER_UID}%2FP1%2Flight.jpg`,
            },
          ],
          [
            "a nested file",
            {
              ...one,
              url: `${BUCKET}post-photos%2F${OWNER_UID}%2FP1%2Fx%2F${one.id}.jpg`,
            },
          ],
          ["http", { ...one, url: one.url.replace("https://", "http://") }],
          ["too long", { ...one, url: one.url + "x".repeat(2048) }],
          ["an extra key", { ...one, caption: "hi" }],
          ["no size", { id: one.id, url: one.url }],
          ["a fractional width", { ...one, w: 1600.5 }],
          ["a zero height", { ...one, h: 0 }],
          ["a width past 4096", { ...one, w: 4097 }],
          ["a text width", { ...one, w: "1600" }],
          [
            "an id with a slash",
            {
              ...one,
              id: "Aaaa/aaa1",
              url: photoUrl(OWNER_UID, "P1", "Aaaa/aaa1"),
            },
          ],
          [
            "a short id",
            { ...one, id: "Aa1", url: photoUrl(OWNER_UID, "P1", "Aa1") },
          ],
          ["not a map", one.url],
          ["null", null],
        ];
        for (const [, entry] of bad) {
          await assertFails(setPhotos(db, "P1", [entry]));
          // A bad photo after a good one is refused too: every index is
          // checked.
          await assertFails(setPhotos(db, "P1", [photo(1), entry]));
        }
        await assertFails(setPhotos(db, "P1", "not a list"));
        await assertFails(setPhotos(db, "P1", { 0: one }));
        // Anchor: the same write with its own photo lands.
        await assertSucceeds(setPhotos(db, "P1", [one]));
      });

      it("nobody else can name photos on it, a follower or a stranger", async () => {
        await seedPost("P1");
        const strangerDb = env
          .authenticatedContext(STRANGER_UID, VERIFIED)
          .firestore();
        await assertFails(setPhotos(strangerDb, "P1", photos(1)));
        await assertFails(
          setPhotos(strangerDb, "P1", [
            { ...photo(0), url: photoUrl(STRANGER_UID, "P1", IDS[0]) },
          ])
        );
        await seedPost("P2", { photos: photos(2, "P2") });
        await assertFails(setPhotos(strangerDb, "P2", []));
      });

      it("changes nothing else in the same write", async () => {
        await seedPost("P1", {
          routePreview: [
            { lat: 51.5, lon: -0.12 },
            { lat: 51.51, lon: -0.12 },
          ],
        });
        const db = verifiedOwner();
        for (const other of [
          { visibility: "private" },
          { caption: "edited" },
          { distance: 99999 },
          { kudosCount: 5 },
          {
            routeMap: {
              light: `${BUCKET}route-maps%2F${OWNER_UID}%2FP1%2Flight.jpg?alt=media`,
              dark: `${BUCKET}route-maps%2F${OWNER_UID}%2FP1%2Fdark.jpg?alt=media`,
            },
          },
        ]) {
          await assertFails(
            setDoc(
              doc(db, "activities", "P1"),
              { photos: photos(1), ...other },
              { merge: true }
            )
          );
        }
        // Anchor: the photos alone land.
        await assertSucceeds(setPhotos(db, "P1", photos(1)));
        // Visibility alone still changes on a post with photos.
        await assertSucceeds(
          setDoc(
            doc(db, "activities", "P1"),
            { visibility: "followers" },
            { merge: true }
          )
        );
      });

      it("a create carries no photos", async () => {
        const db = verifiedOwner();
        await assertFails(
          setDoc(
            doc(db, "activities", "C1"),
            makeValidActivity({ photos: photos(1, "C1") })
          )
        );
        await assertFails(
          setDoc(doc(db, "activities", "C2"), makeValidActivity({ photos: [] }))
        );
        // Anchor: the same post without them lands.
        await assertSucceeds(
          setDoc(doc(db, "activities", "C3"), makeValidActivity())
        );
      });

      it("an unverified account adds none, and may still take its photos off", async () => {
        await seedPost("P1", { photos: photos(2) });
        const unverifiedDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(setPhotos(unverifiedDb, "P1", photos(3)));
        await assertFails(setPhotos(unverifiedDb, "P1", [photo(0), photo(2)]));
        await assertSucceeds(setPhotos(unverifiedDb, "P1", [photo(1)]));
        // Anchor: verified, the same addition lands.
        await assertSucceeds(setPhotos(verifiedOwner(), "P1", photos(3)));
      });

      it("a restricted account adds photos to its private post only, and may take them off any", async () => {
        await seedPost("PUB", { photos: [photo(0, "PUB")] });
        await seedPost("FOL", { visibility: "followers" });
        await seedPost("PRIV", { visibility: "private" });
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "globalRestrictedUids", OWNER_UID),
            { restrictedAt: new Date() }
          );
        });
        const db = verifiedOwner();
        await assertFails(setPhotos(db, "PUB", photos(2, "PUB")));
        await assertFails(setPhotos(db, "FOL", photos(1, "FOL")));
        await assertSucceeds(setPhotos(db, "PRIV", photos(2, "PRIV")));
        // Taking its own photos off stays open (S4e).
        await assertSucceeds(setPhotos(db, "PUB", []));
      });
    });

    it("client cannot directly write comment doc (server-only)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "comments", "A1", "items", "C1"), {
          authorId: OWNER_UID,
          authorName: "Owner",
          text: "Nice run!",
          createdAt: new Date(),
        })
      );
    });

    it("client cannot directly write crew memberCount (audit #5 — count forgery)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "groups", "crew-a"), {
          name: "Crew A",
          memberCount: 10,
          leaderboardMetric: "workout_count",
          type: "custom",
          createdBy: OWNER_UID,
        });
      });
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        setDoc(
          doc(strangerDb, "groups", "crew-a"),
          { memberCount: 1000000 },
          { merge: true }
        )
      );
    });

    it("client cannot directly write member sub-doc (server-only)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "groups", "crew-a"), {
          name: "Crew A",
          memberCount: 10,
          leaderboardMetric: "workout_count",
          type: "custom",
          createdBy: OWNER_UID,
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "groups", "crew-a", "members", OWNER_UID), {
          joinedAt: new Date(),
          displayName: "Owner",
        })
      );
    });

    it("crews retired: even the creator cannot update or read a legacy crew doc", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "groups", "crew-a"), {
          name: "Crew A",
          memberCount: 10,
          leaderboardMetric: "workout_count",
          type: "custom",
          createdBy: OWNER_UID,
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, "groups", "crew-a"),
          { name: "Crew A Renamed" },
          { merge: true }
        )
      );
      await assertFails(getDoc(doc(ownerDb, "groups", "crew-a")));
    });

    it("kudos reads stay open (regression guard — UI still renders 'Props from' list)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "A1"), {
          ...makeStoredActivity(),
          createdAt: new Date(),
        });
        await setDoc(doc(db, "kudos", "A1", "users", OWNER_UID), {
          createdAt: new Date(),
        });
      });
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertSucceeds(
        getDoc(doc(strangerDb, "kudos", "A1", "users", OWNER_UID))
      );
    });
  }
);

// ════════════════════════════════════════════════════════════════════
// audit PR 3 (#3 + #6 + #12) — feed + notification creates are now
// server-only. Pre-PR-3 the client wrote `/feeds/{recipient}/items`
// and `/notifications/{recipient}/items` directly. `authorId ==
// auth.uid` stopped impersonation but couldn't gate volume — a
// script could fan out 100k items into any follower's feed or push
// fake-looking notifications. Rules now deny client create; the
// onActivityCreated trigger handles feed fan-out, and notification
// creation is folded into toggleKudosCallable + addCommentCallable.
//
// Owner can still read + delete their own feed / notifications.
// Delete is gated by `isOwnerAndNotDeleting` to preserve the
// "deleting users do not write anywhere" R1A invariant.
// ════════════════════════════════════════════════════════════════════
suite(
  "firestore.rules — feed + notification writes denied at client (audit #3 + #6)",
  () => {
    let env: RulesTestEnvironment;

    beforeAll(async () => {
      const [host, portStr] = (EMULATOR_HOST || "").split(":");
      env = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: {
          rules: readFileSync("firestore.rules", "utf8"),
          host,
          port: Number(portStr),
        },
      });
    });

    afterAll(async () => {
      await env?.cleanup();
    });

    beforeEach(async () => {
      await env.clearFirestore();
    });

    it("client cannot directly create a feed item in their own feed (server-only)", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "feeds", OWNER_UID, "items", "I1"), {
          activityId: "act1",
          authorId: OWNER_UID,
          summary: "tried to inject a feed item",
          createdAt: new Date(),
        })
      );
    });

    it("client cannot fan-out into another user's feed (audit #3 — feed spam)", async () => {
      const attackerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        setDoc(doc(attackerDb, "feeds", OWNER_UID, "items", "I1"), {
          activityId: "act1",
          authorId: STRANGER_UID, // matches sender — pre-PR-3 this passed
          summary: "spam content",
          createdAt: new Date(),
        })
      );
    });

    it("owner can still read their own feed (regression guard)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "feeds", OWNER_UID, "items", "I1"), {
          schemaVersion: 2,
          activityId: "act1",
          authorId: OTHER_UID,
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        getDoc(doc(ownerDb, "feeds", OWNER_UID, "items", "I1"))
      );
    });

    it("refuses historical summaries at server get and list during migration", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), "feeds", OWNER_UID, "items", "legacy"),
          {
            activityId: "private-run",
            authorId: OTHER_UID,
            summary: "Private run · 5.0 km · 25:00",
            createdAt: new Date(),
          }
        );
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        getDocFromServer(doc(ownerDb, "feeds", OWNER_UID, "items", "legacy"))
      );
      await assertFails(
        getDocsFromServer(
          query(
            collection(ownerDb, "feeds", OWNER_UID, "items"),
            orderBy("createdAt", "desc"),
            limit(20)
          )
        )
      );
    });

    it("lists a full page of safe indexes alongside unreadable historical copies", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const batch = writeBatch(db);
        batch.set(doc(db, "feeds", OWNER_UID, "items", "legacy"), {
          activityId: "private-run",
          authorId: OTHER_UID,
          summary: "Private session",
          createdAt: new Date(),
        });
        for (let i = 0; i < 25; i += 1) {
          batch.set(doc(db, "feeds", OWNER_UID, "items", `safe-${i}`), {
            schemaVersion: 2,
            activityId: `activity-${i}`,
            authorId: OTHER_UID,
            createdAt: new Date(Date.now() + i),
            expiresAt: new Date(Date.now() + 86_400_000),
          });
        }
        await batch.commit();
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      const page = await assertSucceeds(
        getDocsFromServer(
          query(
            collection(ownerDb, "feeds", OWNER_UID, "items"),
            where("schemaVersion", "==", 2),
            orderBy("createdAt", "desc"),
            limit(20)
          )
        )
      );
      expect(page.docs).toHaveLength(20);
      expect(page.docs.every((d) => d.data().schemaVersion === 2)).toBe(true);
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        getDocFromServer(doc(strangerDb, "feeds", OWNER_UID, "items", "safe-0"))
      );
    });

    it("a blocked former follower can read only the routing index, never an old session summary", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "activities", "a1"), {
          authorId: OTHER_UID,
          visibility: "followers",
          runName: "Private run",
          distance: 5000,
        });
        await setDoc(doc(db, "followers", OTHER_UID, "users", OWNER_UID), {
          followedAt: new Date(),
        });
        await setDoc(doc(db, "feeds", OWNER_UID, "items", "legacy"), {
          activityId: "a1",
          authorId: OTHER_UID,
          summary: "Private run · 5.0 km",
        });
        await setDoc(doc(db, "feeds", OWNER_UID, "items", "a1"), {
          schemaVersion: 2,
          activityId: "a1",
          authorId: OTHER_UID,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 86_400_000),
        });
      });
      const followerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        getDocFromServer(doc(followerDb, "activities", "a1"))
      );
      const authorDb = env.authenticatedContext(OTHER_UID).firestore();
      await setDoc(doc(authorDb, "blocks", OTHER_UID, "users", OWNER_UID), {
        blockedAt: serverTimestamp(),
      });
      await assertFails(getDocFromServer(doc(followerDb, "activities", "a1")));
      await assertFails(
        getDocFromServer(doc(followerDb, "feeds", OWNER_UID, "items", "legacy"))
      );
      const index = await assertSucceeds(
        getDocFromServer(doc(followerDb, "feeds", OWNER_UID, "items", "a1"))
      );
      expect(Object.keys(index.data() || {}).sort()).toEqual([
        "activityId",
        "authorId",
        "createdAt",
        "expiresAt",
        "schemaVersion",
      ]);
    });

    it("owner can still delete their own feed item (regression guard — UI inbox clear)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "feeds", OWNER_UID, "items", "I1"), {
          activityId: "act1",
          authorId: OTHER_UID,
          summary: "from a friend",
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        deleteDoc(doc(ownerDb, "feeds", OWNER_UID, "items", "I1"))
      );
    });

    it("stranger cannot delete someone else's feed item", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "feeds", OWNER_UID, "items", "I1"), {
          activityId: "act1",
          authorId: OWNER_UID,
          summary: "private feed item",
          createdAt: new Date(),
        });
      });
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        deleteDoc(doc(strangerDb, "feeds", OWNER_UID, "items", "I1"))
      );
    });

    it("client cannot directly create a notification in their own inbox", async () => {
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertFails(
        setDoc(doc(ownerDb, "notifications", OWNER_UID, "items", "N1"), {
          type: "kudos",
          fromUserId: OWNER_UID,
          message: "self-notification attempt",
          read: false,
          createdAt: new Date(),
        })
      );
    });

    it("client cannot push notifications into another user's inbox (audit #6 — notification spam)", async () => {
      const attackerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        setDoc(doc(attackerDb, "notifications", OWNER_UID, "items", "N1"), {
          type: "kudos",
          fromUserId: STRANGER_UID, // matches sender — pre-PR-3 this passed
          message: "Tropos: click here to claim your prize",
          read: false,
          createdAt: new Date(),
        })
      );
    });

    it("owner can still read their notifications (regression guard)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "notifications", OWNER_UID, "items", "N1"), {
          type: "kudos",
          fromUserId: OTHER_UID,
          message: "you got props",
          read: false,
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        getDoc(doc(ownerDb, "notifications", OWNER_UID, "items", "N1"))
      );
    });

    it("owner can delete their own notification (mark-as-read replacement)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "notifications", OWNER_UID, "items", "N1"), {
          type: "kudos",
          fromUserId: OTHER_UID,
          message: "you got props",
          read: false,
          createdAt: new Date(),
        });
      });
      const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
      await assertSucceeds(
        deleteDoc(doc(ownerDb, "notifications", OWNER_UID, "items", "N1"))
      );
    });

    it("stranger cannot delete someone else's notification", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, "notifications", OWNER_UID, "items", "N1"), {
          type: "kudos",
          fromUserId: OTHER_UID,
          message: "you got props",
          read: false,
          createdAt: new Date(),
        });
      });
      const strangerDb = env.authenticatedContext(STRANGER_UID).firestore();
      await assertFails(
        deleteDoc(doc(strangerDb, "notifications", OWNER_UID, "items", "N1"))
      );
    });
  }
);

// ── Security audit 2026-06: user-doc CREATE self-grant guard ───────────
// computeEffectiveTier (functions/helpers.js) grants server-side Pro on a
// future trialExpiresAt REGARDLESS of subscriptionTier. The create rule
// pins subscriptionTier == 'free' but billingFieldsUnsetOnCreate() must
// also block a client from seeding trial/billing timestamps, or a free
// user self-grants Pro (incl. paid AI compute) with one direct write.
suite("firestore.rules — users/{uid} create self-grant guard", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();

  it("free user CAN create their own doc with no billing fields", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, "users", OWNER_UID), {
        subscriptionTier: "free",
        trialExpiresAt: null,
      })
    );
  });

  it("an owner cannot delete their own users doc, so cannot recreate it bare", async () => {
    // Delete-then-create was the one client path that wiped the fields only
    // the server writes, a used trial among them.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", OWNER_UID), {
        uid: OWNER_UID,
        subscriptionTier: "free",
        hasUsedTrial: true,
        activationJourneyVersion: 2,
        leagueOptIn: true,
      });
    });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(deleteDoc(doc(ownerDb, "users", OWNER_UID)));
    // Replacing the document wholesale drops the same fields, and is
    // refused as an update.
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID), {
        uid: OWNER_UID,
        subscriptionTier: "free",
      })
    );
    let after: Record<string, unknown> | undefined;
    await env.withSecurityRulesDisabled(async (ctx) => {
      after = (await getDoc(doc(ctx.firestore(), "users", OWNER_UID))).data();
    });
    expect(after).toMatchObject({
      hasUsedTrial: true,
      activationJourneyVersion: 2,
      leagueOptIn: true,
    });
  });

  it("free user CANNOT self-grant via a future trialExpiresAt on create", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID), {
        subscriptionTier: "free",
        trialExpiresAt: future,
      })
    );
  });

  it("free user CANNOT seed a future subscriptionExpiresAt on create", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID), {
        subscriptionTier: "free",
        subscriptionExpiresAt: future,
      })
    );
  });

  it("free user CANNOT seed a stripeSubscriptionId on create", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(doc(ownerDb, "users", OWNER_UID), {
        subscriptionTier: "free",
        stripeSubscriptionId: "sub_attacker",
      })
    );
  });

  // ── Earned badges are the server's (App1 Q33, lib/badgeAwards.js).
  //    The app writes the streak's figures to streaks/data and nothing
  //    else there; each refusal is paired with the write it does make. ──
  it("keeps a recovery pause through a legacy Monday rollover and accepts an explicit return", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "users", OWNER_UID),
        {
          healthDataConsent: { at: Timestamp.now(), version: 2 },
        },
        { merge: true }
      );
    });
    const db = env.authenticatedContext(OWNER_UID).firestore();
    const plan = doc(db, "users", OWNER_UID, "programState", "current");
    const pause = { kind: "ill", since: "2026-12-27", askedWeek: "2026-12-21" };
    const week = { weekKey: "2026-12-28" };
    const oldStamp = Timestamp.fromMillis(1);
    await assertSucceeds(
      setDoc(plan, { runPlan: { pause }, planTransitionAt: oldStamp })
    );
    // A full replacement and a merge carrying the last transition both fail.
    await assertFails(setDoc(plan, { runPlan: week }));
    await assertFails(
      setDoc(plan, { runPlan: week, planTransitionAt: oldStamp })
    );
    await assertFails(
      setDoc(plan, { runPlan: deleteField() }, { merge: true })
    );
    await assertSucceeds(setDoc(plan, { runPlan: { ...week, pause } }));
    await assertSucceeds(
      setDoc(plan, { runPlan: week, planTransitionAt: serverTimestamp() })
    );
    // After recovery, ordinary changes still work.
    await assertSucceeds(setDoc(plan, { runPlan: { ...week, next: 2 } }));
  });

  it("blocks a legacy streak and profile batch after the counts become private", async () => {
    const db = env.authenticatedContext(OWNER_UID).firestore();
    const streak = doc(db, "users", OWNER_UID, "streaks", "data");
    const profile = doc(db, "users", OWNER_UID, "public", "profile");
    const privateStreak = { currentStreak: 21, writtenAt: serverTimestamp() };
    await assertSucceeds(setDoc(streak, { currentStreak: 3, privateStreak }));
    await assertSucceeds(setDoc(profile, { currentStreak: 3 }));
    const legacy = writeBatch(db);
    legacy.set(streak, { currentStreak: 0 }, { merge: true });
    legacy.set(profile, { currentStreak: 21 }, { merge: true });
    await assertFails(legacy.commit());
    expect((await getDocFromServer(profile)).data()?.currentStreak).toBe(3);
    await assertFails(setDoc(streak, { currentStreak: 0 }));
    await assertFails(
      setDoc(streak, { privateStreak: { currentStreak: 0 } }, { merge: true })
    );
    await assertSucceeds(
      setDoc(
        streak,
        {
          currentStreak: 4,
          privateStreak: { ...privateStreak, currentStreak: 22 },
        },
        { merge: true }
      )
    );
    expect(
      (await getDocFromServer(streak)).data()?.privateStreak.currentStreak
    ).toBe(22);
  });

  it("owner writes the streak's figures to streaks/data — succeeds", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "streaks", "data"),
        { currentStreak: 3, longestStreak: 7, lastActiveDate: "2026-06-07" },
        { merge: true }
      )
    );
  });

  it("owner awards itself a badge on streaks/data — fails", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "streaks", "data"),
        { badges: [{ id: "first_step", earnedAt: "2026-06-07" }] },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(
        doc(ownerDb, "users", OWNER_UID, "streaks", "data"),
        { earlyLogDays: ["2026-06-01", "2026-06-02"] },
        { merge: true }
      )
    );
  });

  it("owner keeps the server's badges while writing the streak — succeeds; changing them fails", async () => {
    const path = `users/${OWNER_UID}/streaks/data`;
    const badges = [
      {
        id: "first_step",
        earnedAt: "2026-06-07T08:00:00.000Z",
        earnedBy: { kind: "workout", id: "w1" },
      },
    ];
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), {
        badges,
        earlyLogDays: ["2026-06-01"],
      });
    });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, path), { currentStreak: 4 }, { merge: true })
    );
    await assertFails(
      setDoc(
        doc(ownerDb, path),
        { badges: [...badges, { id: "year_long", earnedAt: "2026-06-08" }] },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(doc(ownerDb, path), { badges: [] }, { merge: true })
    );
    await assertFails(
      setDoc(
        doc(ownerDb, path),
        { earlyLogDays: ["2026-06-01", "2026-06-02"] },
        { merge: true }
      )
    );
    // A full overwrite drops them, which is a change too.
    await assertFails(setDoc(doc(ownerDb, path), { currentStreak: 5 }));
    // No client takes the document, and its badges, away.
    await assertFails(deleteDoc(doc(ownerDb, path)));
  });
});

/* This suite held the partner-bond rules first (SOCIAL S3), and the
   suites below it were nested here as they were written. The bond's rule
   went with partner streaks (Trim1 call 3(b), 12 November 2026);
   firestore.partnerBonds.rules.test.ts pins that nobody reads or writes
   a bond now. */
suite(
  "firestore.rules — social child reads, reports, diagnostics, push tokens",
  () => {
    let env: RulesTestEnvironment;

    beforeAll(async () => {
      const [host, portStr] = (EMULATOR_HOST || "").split(":");
      env = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: {
          rules: readFileSync("firestore.rules", "utf8"),
          host,
          port: Number(portStr),
        },
      });
    });

    afterAll(async () => {
      await env?.cleanup();
    });

    beforeEach(async () => {
      await env.clearFirestore();
    });

    // ── Packet 13 — kudos/comment child reads obey parent visibility ──────
    describe("social child reads follow the parent activity's visibility", () => {
      const AUTHOR = "activity-author";
      const FOLLOWER = "follower-uid";
      const STRANGER = "stranger-uid";
      const ACT = "act-1";

      async function seedActivity(visibility: string) {
        await env.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          await setDoc(doc(db, "activities", ACT), {
            authorId: AUTHOR,
            visibility,
          });
          // A kudos child + a comment child to read back.
          await setDoc(doc(db, "kudos", ACT, "users", AUTHOR), {
            createdAt: serverTimestamp(),
          });
          await setDoc(doc(db, "comments", ACT, "items", "c1"), {
            authorId: AUTHOR,
            text: "hi",
            createdAt: serverTimestamp(),
          });
        });
      }
      async function seedFollower(uid: string) {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "followers", AUTHOR, "users", uid),
            {
              since: serverTimestamp(),
            }
          );
        });
      }
      const kudosDoc = (uid: string) =>
        doc(
          env.authenticatedContext(uid).firestore(),
          "kudos",
          ACT,
          "users",
          AUTHOR
        );
      const kudosCol = (uid: string) =>
        collection(
          env.authenticatedContext(uid).firestore(),
          "kudos",
          ACT,
          "users"
        );
      const commentDoc = (uid: string) =>
        doc(
          env.authenticatedContext(uid).firestore(),
          "comments",
          ACT,
          "items",
          "c1"
        );
      const commentCol = (uid: string) =>
        collection(
          env.authenticatedContext(uid).firestore(),
          "comments",
          ACT,
          "items"
        );

      it("PUBLIC: any authed user can read kudos + comment children", async () => {
        await seedActivity("public");
        await assertSucceeds(getDoc(kudosDoc(STRANGER)));
        await assertSucceeds(getDocs(kudosCol(STRANGER)));
        await assertSucceeds(getDoc(commentDoc(STRANGER)));
        await assertSucceeds(getDocs(commentCol(STRANGER)));
      });

      it("PRIVATE: owner reads children; a stranger cannot", async () => {
        await seedActivity("private");
        await assertSucceeds(getDoc(kudosDoc(AUTHOR)));
        await assertSucceeds(getDocs(commentCol(AUTHOR)));
        await assertFails(getDoc(kudosDoc(STRANGER)));
        await assertFails(getDocs(kudosCol(STRANGER)));
        await assertFails(getDoc(commentDoc(STRANGER)));
        await assertFails(getDocs(commentCol(STRANGER)));
      });

      it("FOLLOWERS: a current follower reads; a former follower / stranger cannot", async () => {
        await seedActivity("followers");
        await seedFollower(FOLLOWER);
        await assertSucceeds(getDoc(kudosDoc(FOLLOWER)));
        await assertSucceeds(getDocs(commentCol(FOLLOWER)));
        // Not a follower.
        await assertFails(getDoc(kudosDoc(STRANGER)));
        await assertFails(getDoc(commentDoc(STRANGER)));
      });

      it("FOLLOWERS: a follower blocked either way reads no children, as the parent", async () => {
        await seedActivity("followers");
        await seedFollower(FOLLOWER);
        for (const [blocker, blocked] of [
          [AUTHOR, FOLLOWER],
          [FOLLOWER, AUTHOR],
        ]) {
          await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(
              doc(ctx.firestore(), "blocks", blocker, "users", blocked),
              {
                blockedAt: serverTimestamp(),
              }
            );
          });
          await assertFails(getDoc(kudosDoc(FOLLOWER)));
          await assertFails(getDocs(kudosCol(FOLLOWER)));
          await assertFails(getDoc(commentDoc(FOLLOWER)));
          await assertFails(getDocs(commentCol(FOLLOWER)));
          await env.withSecurityRulesDisabled(async (ctx) => {
            await deleteDoc(
              doc(ctx.firestore(), "blocks", blocker, "users", blocked)
            );
          });
        }
        // Unblocked again: the follower reads, so the refusals were the block.
        await assertSucceeds(getDoc(kudosDoc(FOLLOWER)));
      });

      it("TRANSITION: a stranger who could read a public child loses access when it turns private", async () => {
        await seedActivity("public");
        await assertSucceeds(getDoc(kudosDoc(STRANGER)));
        // Owner flips the parent to private.
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "activities", ACT),
            { authorId: AUTHOR, visibility: "private" },
            { merge: true }
          );
        });
        await assertFails(getDoc(kudosDoc(STRANGER)));
        await assertFails(getDocs(kudosCol(STRANGER)));
        await assertFails(getDoc(commentDoc(STRANGER)));
      });

      it("a child whose parent activity does not exist is not readable", async () => {
        // No seedActivity — parent missing.
        await assertFails(getDoc(kudosDoc(STRANGER)));
        await assertFails(getDoc(commentDoc(STRANGER)));
      });
    });

    // ── Packet 14 — reportAuthority is server-only (unforgeable marker) ────
    describe("reportAuthority is denied to all clients", () => {
      it("an authed client cannot create or read a reportAuthority doc", async () => {
        const db = env.authenticatedContext(OTHER_UID).firestore();
        await assertFails(
          setDoc(doc(db, "reportAuthority", "forged"), {
            version: 1,
            targetType: "activity",
            targetId: "victim-activity",
            targetUid: "victim",
          })
        );
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "reportAuthority", "real"), {
            version: 1,
          });
        });
        await assertFails(getDoc(doc(db, "reportAuthority", "real")));
      });
    });

    // ── Packet 14 lockdown — /reports is server-only (createReport callable) ──
    describe("reports direct writes are denied to clients", () => {
      it("an authed client cannot create a report", async () => {
        const client = env.authenticatedContext(OTHER_UID).firestore();
        await assertFails(
          setDoc(doc(client, "reports", "client-forged-report"), {
            reporterId: OTHER_UID,
            targetType: "activity",
            targetId: "activity-a",
            targetUid: "victim-b",
            status: "pending",
          })
        );
      });

      it("an authed client cannot update an existing report", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "reports", "existing-report"), {
            reporterId: OTHER_UID,
            status: "pending",
          });
        });
        const client = env.authenticatedContext(OTHER_UID).firestore();
        await assertFails(
          setDoc(
            doc(client, "reports", "existing-report"),
            { targetUid: "victim-b" },
            { merge: true }
          )
        );
      });
    });

    // ── Packets 17+19 lockdown — push device tokens are server-only ──
    // Re-cut 2026-08-03 from stale PR #1635 (whose branch would have
    // REVERTED later allow-list fixes; only this lock was still wanted).
    // The client's push registration goes through claimPushDeviceToken /
    // releasePushDeviceToken; no client code reads or writes these paths
    // (pushNotifications.ts). An owner-readable device list would leak
    // token bindings, so even the OWNER is denied.
    describe("a user can read their OWN crash reports (/diagnostics)", () => {
      // `errorReporting.persistToFirestore` writes here and
      // `src/pages/Diagnostics.tsx` reads here — but read was denied, so the
      // page built to surface a crash always rendered "none logged" while the
      // crash sat in Firestore. Found chasing a real "Something went wrong" on
      // the Train route: the evidence existed and the app could not read it.
      it("the owner can read their own error doc", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "errors", "e1"),
            {
              message: "boom",
              createdAt: 1,
            }
          );
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertSucceeds(
          getDoc(doc(ownerDb, "users", OWNER_UID, "errors", "e1"))
        );
      });

      it("another user cannot read it", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "errors", "e2"),
            {
              message: "boom",
              createdAt: 1,
            }
          );
        });
        const otherDb = env.authenticatedContext(OTHER_UID).firestore();
        await assertFails(
          getDoc(doc(otherDb, "users", OWNER_UID, "errors", "e2"))
        );
      });

      it("the owner still cannot rewrite or delete their crash history", async () => {
        // The create-only stance is what stops a compromised session editing
        // its own trail; owner-READ does not weaken it.
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "errors", "e3"),
            {
              message: "boom",
              createdAt: 1,
            }
          );
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(
          setDoc(doc(ownerDb, "users", OWNER_UID, "errors", "e3"), {
            message: "rewritten",
          })
        );
        await assertFails(
          deleteDoc(doc(ownerDb, "users", OWNER_UID, "errors", "e3"))
        );
      });
    });

    describe("push device tokens + claim ledger are server-only", () => {
      it("the owner cannot write their own device-token doc", async () => {
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(
          setDoc(doc(ownerDb, "users", OWNER_UID, "devices", "token-hash-a"), {
            token: "fcm-token",
            createdAt: 1,
          })
        );
      });

      it("the owner cannot read their own device-token doc", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "devices", "token-hash-a"),
            { token: "fcm-token" }
          );
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(
          getDoc(doc(ownerDb, "users", OWNER_UID, "devices", "token-hash-a"))
        );
      });

      it("the owner cannot delete a device-token doc (revocation is the callable's)", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(
            doc(ctx.firestore(), "users", OWNER_UID, "devices", "token-hash-b"),
            { token: "fcm-token" }
          );
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(
          deleteDoc(doc(ownerDb, "users", OWNER_UID, "devices", "token-hash-b"))
        );
      });

      it("fcmTokenClaims is unreadable and unwritable, even for the token's owner", async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "fcmTokenClaims", "token-hash-a"), {
            ownerUid: OWNER_UID,
            status: "claimed",
          });
        });
        const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
        await assertFails(
          getDoc(doc(ownerDb, "fcmTokenClaims", "token-hash-a"))
        );
        await assertFails(
          setDoc(doc(ownerDb, "fcmTokenClaims", "token-hash-a"), {
            ownerUid: OTHER_UID,
          })
        );
      });
    });
  }
);

// HealthKit steps flag doc (Prompt 3). It lives at
// users/{uid}/settings/healthKit and is covered by the generic
// users/{uid}/settings/{doc} rule (owner read/write, denied while deleting).
// These pin the owner-only contract so the client write can never be
// silently rejected — the hideWeightNumber incident's failure mode.
suite("firestore.rules — users/{uid}/settings/healthKit", () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    const [host, portStr] = (EMULATOR_HOST || "").split(":");
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host,
        port: Number(portStr),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  const HEALTHKIT = ["users", OWNER_UID, "settings", "healthKit"] as const;

  it("owner writes the {primingShown, connected} shape — succeeds", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(ownerDb, ...HEALTHKIT), {
        primingShown: true,
        connected: true,
      })
    );
  });

  it("owner merges a single flag — succeeds", async () => {
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(
      setDoc(
        doc(ownerDb, ...HEALTHKIT),
        { primingShown: true },
        { merge: true }
      )
    );
  });

  it("owner reads its own healthKit flag — succeeds", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ...HEALTHKIT), {
        primingShown: true,
        connected: false,
      });
    });
    const ownerDb = env.authenticatedContext(OWNER_UID).firestore();
    await assertSucceeds(getDoc(doc(ownerDb, ...HEALTHKIT)));
  });

  it("another user cannot read the owner's healthKit flag — fails", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ...HEALTHKIT), {
        primingShown: true,
        connected: true,
      });
    });
    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(getDoc(doc(otherDb, ...HEALTHKIT)));
  });

  it("another user cannot write the owner's healthKit flag — fails", async () => {
    const otherDb = env.authenticatedContext(OTHER_UID).firestore();
    await assertFails(
      setDoc(doc(otherDb, ...HEALTHKIT), { connected: true }, { merge: true })
    );
  });

  it("an unauthenticated client cannot read or write — fails", async () => {
    const anonDb = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, ...HEALTHKIT)));
    await assertFails(setDoc(doc(anonDb, ...HEALTHKIT), { connected: true }));
  });
});
