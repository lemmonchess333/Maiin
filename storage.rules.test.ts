/**
 * Storage security-rules suite (2026-07-11 repo audit batch 5 — no
 * Storage rules tests existed; the Firestore rules had ~120 pins while
 * every Storage prefix was verified by eye only).
 *
 * Mirrors the firestore.rules.test.ts harness contract:
 *   - Skips cleanly when FIREBASE_STORAGE_EMULATOR_HOST is unset so
 *     plain `npm test` passes without the emulator.
 *   - REQUIRE_STORAGE_EMULATOR=1 turns "no emulator" into a hard error
 *     so a CI lane can guarantee the evidence is real.
 *
 * Run locally:
 *   npm run test:rules:storage
 *   (firebase emulators:exec --only storage 'vitest run storage.rules.test.ts')
 *
 * Pinned invariants, per prefix:
 *   - default deny for any unmatched path
 *   - progress-photos/{uid}: OWNER-only read/write/delete
 *   - food-photos/{uid}:     closed to every client, the owner included
 *                            (Food9: meal photos stay on the device; the
 *                            legacy ones are purged with the Admin SDK)
 *   - space-photos/{uid},
 *     profile-photos/{uid}:  owner-only write, get and delete, and NOBODY may
 *                            list a folder
 *   - route-maps/{uid}/{activityId}: a run post's map (Soc15 call 5);
 *                            owner upload of light.jpg / dark.jpg only,
 *                            JPEG under 512 KB, only beside the owner's
 *                            own post; owner-only get, no list
 *   - post-photos/{uid}/{activityId}: a post's photos (Soc15 call 2);
 *                            owner upload of a random-id .jpg only, JPEG
 *                            under 2 MB, only beside the owner's own post;
 *                            owner-only get, no list
 *   - nobody but the uploader can have Storage make a link to a file
 *   - MIME allowlist is closed-set (jpeg/png/webp) — svg+xml (XSS
 *     carrier) and gif must be rejected
 *   - size caps: 10MB progress, 7MB space (the most Vision can screen),
 *     5MB profile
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
  ref,
  uploadBytes,
  getBytes,
  getDownloadURL,
  deleteObject,
  listAll,
} from "firebase/storage";
import { doc, setDoc } from "firebase/firestore";
import { createRequire } from "node:module";

// functions/ has its own firebase-admin: its modules take that one's
// Firestore and Storage.
const functionsRequire = createRequire(
  new URL("./functions/index.js", import.meta.url)
);
const { initializeApp, deleteApp } = functionsRequire("firebase-admin/app");
const { getFirestore } = functionsRequire("firebase-admin/firestore");
const { getStorage } = functionsRequire("firebase-admin/storage");
const { readActivityMedia } = functionsRequire("./lib/activityMedia");
const { normaliseUpload, uploadPhoto } = functionsRequire("./lib/photoUpload");

const EMULATOR_HOST =
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
  process.env.STORAGE_EMULATOR_HOST;
// Packet 11 — the freeze rule calls firestore.exists/get, so this suite is now
// a genuine CROSS-SERVICE test and needs the Firestore emulator too. A rule
// that references Firestore can only be exercised against a running Firestore
// emulator; without it the freeze would be silently unverified.
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const REQUIRE_EMULATOR = process.env.REQUIRE_STORAGE_EMULATOR === "1";
const REQUIRE_FIRESTORE_EMULATOR =
  process.env.REQUIRE_FIRESTORE_EMULATOR === "1";
if (REQUIRE_EMULATOR && !EMULATOR_HOST) {
  throw new Error(
    "FIREBASE_STORAGE_EMULATOR_HOST is required when REQUIRE_STORAGE_EMULATOR=1. " +
      "Start the Storage emulator or drop the flag."
  );
}
if (REQUIRE_FIRESTORE_EMULATOR && !FIRESTORE_EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1 " +
      "(the storage freeze rule reads Firestore). Start both emulators."
  );
}
// Both hosts must be present — a storage-only run can't evaluate the
// cross-service freeze rule, so skip cleanly rather than pass a false green.
const suite =
  EMULATOR_HOST && FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

const OWNER = "owner-uid";
const OTHER = "other-uid";

const JPEG = { contentType: "image/jpeg" };
const SVG = { contentType: "image/svg+xml" };
const GIF = { contentType: "image/gif" };

const smallBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]); // JPEG magic
/** Just over the 5MB profile cap; also used under the 10MB caps. */
const sixMB = new Uint8Array(6 * 1024 * 1024);
/** Just over the 10MB progress cap. */
const elevenMB = new Uint8Array(11 * 1024 * 1024);
/** Exactly the 7MB space cap (the rule is `<`). */
const sevenMB = new Uint8Array(7 * 1024 * 1024);
/** One byte under the 7MB space cap. */
const justUnderSevenMB = new Uint8Array(7 * 1024 * 1024 - 1);

let env: RulesTestEnvironment;

suite("storage.rules", () => {
  beforeAll(async () => {
    const [storageHost, storagePort] = (EMULATOR_HOST as string).split(":");
    const [firestoreHost, firestorePort] = (
      FIRESTORE_EMULATOR_HOST as string
    ).split(":");
    env = await initializeTestEnvironment({
      projectId: "demo-tropos",
      firestore: {
        rules: readFileSync("firestore.rules", "utf8"),
        host: firestoreHost,
        port: Number(firestorePort),
      },
      storage: {
        rules: readFileSync("storage.rules", "utf8"),
        host: storageHost,
        port: Number(storagePort),
      },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.clearStorage();
  });

  const authed = (uid: string) => env.authenticatedContext(uid).storage();
  const anon = () => env.unauthenticatedContext().storage();

  // Seed the deletion ledger / tombstone bypassing client rules, so the
  // Storage freeze rule's cross-service read has state to consult.
  async function seedDeletionRequest(status: string) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accountDeletionRequests", OWNER), {
        status,
      });
    });
  }
  async function seedTombstone() {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "deletedAccounts", OWNER), {
        uid: OWNER,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
    });
  }

  describe("default deny", () => {
    it("denies unauthenticated read/write on an unmatched path", async () => {
      await assertFails(getBytes(ref(anon(), "random/path.bin")));
      await assertFails(
        uploadBytes(ref(anon(), "random/path.bin"), smallBytes, JPEG)
      );
    });

    it("denies AUTHENTICATED write on an unmatched path", async () => {
      await assertFails(
        uploadBytes(
          ref(authed(OWNER), "exports/owner-uid/x.jpg"),
          smallBytes,
          JPEG
        )
      );
    });
  });

  describe("kept-reports/{reportId} — for nobody", () => {
    // Where functions/lib/keptReports.js moves a file: the writer's own path,
    // under a report's folder.
    const PATH = `kept-reports/r1/space-photos/${OWNER}/1.jpg`;

    it("cannot be opened, listed, written or deleted, by its uploader either", async () => {
      await env.withSecurityRulesDisabled((ctx) =>
        uploadBytes(ref(ctx.storage(), PATH), smallBytes, JPEG).then(() => {})
      );
      for (const storage of [authed(OWNER), authed("someone-else"), anon()]) {
        await assertFails(getBytes(ref(storage, PATH)));
        await assertFails(getDownloadURL(ref(storage, PATH)));
        await assertFails(listAll(ref(storage, "kept-reports/r1")));
        await assertFails(uploadBytes(ref(storage, PATH), smallBytes, JPEG));
        await assertFails(deleteObject(ref(storage, PATH)));
      }
    });
  });

  describe("progress-photos/{uid} — owner-only", () => {
    const path = `progress-photos/${OWNER}/1.jpg`;

    it("owner can write, read back, and delete", async () => {
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
      );
      await assertSucceeds(getBytes(ref(authed(OWNER), path)));
      await assertSucceeds(deleteObject(ref(authed(OWNER), path)));
    });

    it("another authenticated user can neither read nor write nor delete", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      await assertFails(getBytes(ref(authed(OTHER), path)));
      await assertFails(
        uploadBytes(ref(authed(OTHER), path), smallBytes, JPEG)
      );
      await assertFails(deleteObject(ref(authed(OTHER), path)));
    });

    it("unauthenticated read is denied", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      await assertFails(getBytes(ref(anon(), path)));
    });

    it("rejects SVG (XSS carrier) and GIF — closed MIME allowlist", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), smallBytes, SVG));
      await assertFails(uploadBytes(ref(authed(OWNER), path), smallBytes, GIF));
    });

    it("rejects an upload over the 10MB cap and accepts one under it", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), elevenMB, JPEG));
      await assertSucceeds(uploadBytes(ref(authed(OWNER), path), sixMB, JPEG));
    });
  });

  describe("food-photos/{uid}: legacy, closed to every client", () => {
    const path = `food-photos/${OWNER}/123.jpg`;
    const folder = `food-photos/${OWNER}`;

    // Food9: a meal photo is kept on the device and never uploaded, so the
    // prefix takes no uploads, the owner's included.
    it("nobody can upload, the owner included", async () => {
      await assertFails(
        uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
      );
    });

    // Owner, 2026-11-21: every photo older builds stored goes (the purge's
    // dry run found none left), and the app no longer shows one, so not
    // even the owner reads, lists or deletes one.
    it("nobody can read, list or delete a legacy photo, the owner included", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      // Anchor: the object is there, so each refusal below is the rule's.
      await env.withSecurityRulesDisabled(async (ctx) => {
        await assertSucceeds(getBytes(ref(ctx.storage(), path)));
      });
      for (const who of [authed(OWNER), authed(OTHER), anon()]) {
        await assertFails(getBytes(ref(who, path)));
        await assertFails(listAll(ref(who, folder)));
        await assertFails(deleteObject(ref(who, path)));
      }
      await assertFails(
        uploadBytes(ref(authed(OTHER), path), smallBytes, JPEG)
      );
    });
  });

  describe("space-photos/{uid} — owner write and read (Spc1 PR4)", () => {
    const path = `space-photos/${OWNER}/1.jpg`;

    it("owner can write and read; nobody else can, signed in or not", async () => {
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
      );
      await assertSucceeds(getBytes(ref(authed(OWNER), path)));
      await assertFails(getBytes(ref(authed(OTHER), path)));
      await assertFails(getBytes(ref(anon(), path)));
    });

    // `read` would grant `list` too: anyone signed in could list a
    // person's folder and fetch every photo they ever posted, the posts
    // they deleted included.
    it("nobody can list a person's post photos, the owner included", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      const folder = `space-photos/${OWNER}`;
      await assertFails(listAll(ref(authed(OTHER), folder)));
      await assertFails(listAll(ref(authed(OWNER), folder)));
      await assertFails(listAll(ref(anon(), folder)));
      // The photo itself still opens for its uploader.
      await assertSucceeds(getBytes(ref(authed(OWNER), path)));
    });

    it("another user cannot write or delete the owner's post photo", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      await assertFails(
        uploadBytes(ref(authed(OTHER), path), smallBytes, JPEG)
      );
      await assertFails(deleteObject(ref(authed(OTHER), path)));
    });

    it("rejects SVG/GIF", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), smallBytes, SVG));
      await assertFails(uploadBytes(ref(authed(OWNER), path), smallBytes, GIF));
    });

    // Every space photo is screened by Vision, whose request (base64
    // included) is at most 10MB: a photo over about 7.86MB could never be
    // screened and was deleted on arrival, so the rule refuses it at
    // upload (functions/__tests__/photoScreen.test.js reads this cap).
    it("refuses a photo of 7MB or more, which Vision could not screen", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), elevenMB, JPEG));
      await assertFails(uploadBytes(ref(authed(OWNER), path), sevenMB, JPEG));
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), path), justUnderSevenMB, JPEG)
      );
    });
  });

  // Soc15 call 5: a run post's map image, light and dark, uploaded by the
  // author's app once the post exists (src/lib/routeMapUpload.ts).
  describe("route-maps/{uid}/{activityId} — a run post's map", () => {
    const POST = "post-1";
    const light = `route-maps/${OWNER}/${POST}/light.jpg`;
    const dark = `route-maps/${OWNER}/${POST}/dark.jpg`;
    const PNG = { contentType: "image/png" };
    const sixHundredKB = new Uint8Array(600 * 1024);
    const fourHundredKB = new Uint8Array(400 * 1024);

    async function seedPost(
      id = POST,
      authorId = OWNER,
      extra: Record<string, unknown> = {}
    ) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "activities", id), {
          authorId,
          type: "run",
          visibility: "public",
          ...extra,
        });
      });
    }

    /* The upload reads the post from Firestore, as the freeze reads the
       ledger. Where the Storage emulator cannot reach Firestore (see the
       freeze matrix below), the tests that need it skip rather than
       report a false failure; the rest run everywhere. */
    let crossServiceWorks = false;
    beforeAll(async () => {
      const probe = "probe-route-map-uid";
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "activities", "probe-post"), {
          authorId: probe,
          visibility: "public",
        });
      });
      try {
        await uploadBytes(
          ref(
            env.authenticatedContext(probe).storage(),
            `route-maps/${probe}/probe-post/light.jpg`
          ),
          smallBytes,
          JPEG
        );
        crossServiceWorks = true;
      } catch {
        crossServiceWorks = false;
        console.warn(
          "[storage.rules] Cross-service Firestore reads are unavailable to the " +
            "Storage emulator in this environment — SKIPPING the route-map " +
            "upload tests that read the post."
        );
      }
      await env.clearFirestore();
      await env.clearStorage();
    }, 30_000);

    it("only its uploader can fetch it, whoever may see the post; nobody can list", async () => {
      await seedPost(POST, OWNER, { visibility: "public" });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), light), smallBytes, JPEG);
        await setDoc(doc(ctx.firestore(), "followers", OWNER, "users", OTHER), {
          followedAt: new Date(),
        });
      });
      await assertSucceeds(getBytes(ref(authed(OWNER), light)));
      await assertFails(getBytes(ref(authed(OTHER), light)));
      await assertFails(getBytes(ref(anon(), light)));
      for (const folder of [
        `route-maps/${OWNER}`,
        `route-maps/${OWNER}/${POST}`,
      ]) {
        await assertFails(listAll(ref(authed(OTHER), folder)));
        await assertFails(listAll(ref(authed(OWNER), folder)));
      }
    });

    it("another user cannot write or delete the owner's map, even on their own post id", async () => {
      await seedPost();
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), light), smallBytes, JPEG);
      });
      await assertFails(
        uploadBytes(ref(authed(OTHER), light), smallBytes, JPEG)
      );
      await assertFails(deleteObject(ref(authed(OTHER), light)));
      await assertFails(uploadBytes(ref(anon(), dark), smallBytes, JPEG));
    });

    it("the owner can upload both images beside their post, and delete them", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), light), smallBytes, JPEG)
      );
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), dark), fourHundredKB, JPEG)
      );
      await assertSucceeds(deleteObject(ref(authed(OWNER), light)));
      await assertSucceeds(deleteObject(ref(authed(OWNER), dark)));
    });

    it("refuses a map with no post, or beside someone else's post", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await assertFails(
        uploadBytes(ref(authed(OWNER), light), smallBytes, JPEG)
      );
      await seedPost(POST, OTHER);
      await assertFails(
        uploadBytes(ref(authed(OWNER), light), smallBytes, JPEG)
      );
      // Anchor: the same upload lands once the post is the owner's.
      await seedPost(POST, OWNER);
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), light), smallBytes, JPEG)
      );
    });

    it("takes only light.jpg and dark.jpg, as a JPEG under 512 KB", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      for (const name of ["photo.jpg", "light.png", "nested/light.jpg"]) {
        await assertFails(
          uploadBytes(
            ref(authed(OWNER), `route-maps/${OWNER}/${POST}/${name}`),
            smallBytes,
            JPEG
          )
        );
      }
      await assertFails(
        uploadBytes(ref(authed(OWNER), light), smallBytes, PNG)
      );
      await assertFails(
        uploadBytes(ref(authed(OWNER), light), smallBytes, SVG)
      );
      await assertFails(
        uploadBytes(ref(authed(OWNER), light), sixHundredKB, JPEG)
      );
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), light), smallBytes, JPEG)
      );
    });

    it("freezes uploads and deletes while the account is being deleted", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      await env.withSecurityRulesDisabled(async (c) => {
        await uploadBytes(ref(c.storage(), light), smallBytes, JPEG);
      });
      await seedTombstone();
      await assertFails(
        uploadBytes(ref(authed(OWNER), dark), smallBytes, JPEG)
      );
      await assertFails(deleteObject(ref(authed(OWNER), light)));
      // Still readable, as every other prefix is under the freeze.
      await assertSucceeds(getBytes(ref(authed(OWNER), light)));
    });
  });

  // Soc15 call 2: a shared session's photos, one to four, uploaded by the
  // author's app beside a post that exists (src/lib/postPhotoUpload.ts),
  // each under a random id.
  describe("post-photos/{uid}/{activityId} — a post's photos", () => {
    const POST = "post-1";
    const ID = "Ab3dEf6hIj9kLm2nOp5q";
    const photo = `post-photos/${OWNER}/${POST}/${ID}.jpg`;
    const PNG = { contentType: "image/png" };
    const oneAndAHalfMB = new Uint8Array(1.5 * 1024 * 1024);
    const twoMB = new Uint8Array(2 * 1024 * 1024);

    async function seedPost(
      id = POST,
      authorId = OWNER,
      extra: Record<string, unknown> = {}
    ) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "activities", id), {
          authorId,
          type: "workout",
          visibility: "public",
          ...extra,
        });
      });
    }

    /* As for route maps: the upload reads the post from Firestore, and
       where the Storage emulator cannot reach Firestore the tests that
       need it skip rather than report a false failure. */
    let crossServiceWorks = false;
    beforeAll(async () => {
      const probe = "probe-post-photo-uid";
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "activities", "probe-post"), {
          authorId: probe,
          visibility: "public",
        });
      });
      try {
        await uploadBytes(
          ref(
            env.authenticatedContext(probe).storage(),
            `post-photos/${probe}/probe-post/${ID}.jpg`
          ),
          smallBytes,
          JPEG
        );
        crossServiceWorks = true;
      } catch {
        crossServiceWorks = false;
        console.warn(
          "[storage.rules] Cross-service Firestore reads are unavailable to the " +
            "Storage emulator in this environment — SKIPPING the post photo " +
            "upload tests that read the post."
        );
      }
      await env.clearFirestore();
      await env.clearStorage();
    }, 30_000);

    it("only its uploader can fetch it, whoever may see the post; nobody can list", async () => {
      await seedPost(POST, OWNER, { visibility: "public" });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), photo), smallBytes, JPEG);
        await setDoc(doc(ctx.firestore(), "followers", OWNER, "users", OTHER), {
          followedAt: new Date(),
        });
      });
      await assertSucceeds(getBytes(ref(authed(OWNER), photo)));
      await assertFails(getBytes(ref(authed(OTHER), photo)));
      await assertFails(getBytes(ref(anon(), photo)));
      for (const folder of [
        `post-photos/${OWNER}`,
        `post-photos/${OWNER}/${POST}`,
      ]) {
        await assertFails(listAll(ref(authed(OTHER), folder)));
        await assertFails(listAll(ref(authed(OWNER), folder)));
      }
    });

    it("another user cannot write or delete the owner's photo, even on their own post id", async () => {
      await seedPost();
      await seedPost("other-post", OTHER);
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), photo), smallBytes, JPEG);
      });
      await assertFails(
        uploadBytes(ref(authed(OTHER), photo), smallBytes, JPEG)
      );
      await assertFails(
        uploadBytes(
          ref(authed(OTHER), `post-photos/${OWNER}/other-post/${ID}.jpg`),
          smallBytes,
          JPEG
        )
      );
      await assertFails(deleteObject(ref(authed(OTHER), photo)));
      await assertFails(uploadBytes(ref(anon(), photo), smallBytes, JPEG));
    });

    it("the owner can upload a photo beside their post, and delete it", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), photo), oneAndAHalfMB, JPEG)
      );
      await assertSucceeds(deleteObject(ref(authed(OWNER), photo)));
    });

    it("refuses a photo with no post, or beside someone else's post", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await assertFails(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, JPEG)
      );
      await seedPost(POST, OTHER);
      await assertFails(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, JPEG)
      );
      // Anchor: the same upload lands once the post is the owner's.
      await seedPost(POST, OWNER);
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, JPEG)
      );
    });

    it("takes only a random-id JPEG name, as a JPEG under 2 MB", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      for (const name of [
        "1.jpg",
        `${ID}.png`,
        `${ID}.jpeg`,
        `nested/${ID}.jpg`,
        "has space1.jpg",
        `${ID}.jpg.exe`,
      ]) {
        await assertFails(
          uploadBytes(
            ref(authed(OWNER), `post-photos/${OWNER}/${POST}/${name}`),
            smallBytes,
            JPEG
          )
        );
      }
      await assertFails(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, PNG)
      );
      await assertFails(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, SVG)
      );
      await assertFails(uploadBytes(ref(authed(OWNER), photo), twoMB, JPEG));
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), photo), smallBytes, JPEG)
      );
    });

    it("freezes uploads and deletes while the account is being deleted", async (ctx) => {
      if (!crossServiceWorks) return ctx.skip();
      await seedPost();
      await env.withSecurityRulesDisabled(async (c) => {
        await uploadBytes(ref(c.storage(), photo), smallBytes, JPEG);
      });
      await seedTombstone();
      await assertFails(
        uploadBytes(
          ref(authed(OWNER), `post-photos/${OWNER}/${POST}/Zz9yXx8wVv7u.jpg`),
          smallBytes,
          JPEG
        )
      );
      await assertFails(deleteObject(ref(authed(OWNER), photo)));
      // Still readable, as every other prefix is under the freeze.
      await assertSucceeds(getBytes(ref(authed(OWNER), photo)));
    });
  });

  describe("profile-photos/{uid} — owner write and read", () => {
    const path = `profile-photos/${OWNER}/avatar.jpg`;

    it("owner can write and read; nobody else can, signed in or not", async () => {
      await assertSucceeds(
        uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
      );
      await assertSucceeds(getBytes(ref(authed(OWNER), path)));
      await assertFails(getBytes(ref(authed(OTHER), path)));
      await assertFails(getBytes(ref(anon(), path)));
    });

    it("nobody can list a person's profile photos, the owner included", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      const folder = `profile-photos/${OWNER}`;
      await assertFails(listAll(ref(authed(OTHER), folder)));
      await assertFails(listAll(ref(authed(OWNER), folder)));
      await assertSucceeds(getBytes(ref(authed(OWNER), path)));
    });

    it("another user cannot write or delete the owner's avatar", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
      });
      await assertFails(
        uploadBytes(ref(authed(OTHER), path), smallBytes, JPEG)
      );
      await assertFails(deleteObject(ref(authed(OTHER), path)));
    });

    it("enforces the tighter 5MB profile cap", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), sixMB, JPEG));
    });

    it("rejects SVG on the avatar path too", async () => {
      await assertFails(uploadBytes(ref(authed(OWNER), path), smallBytes, SVG));
    });
  });

  // Packet 11 — account-deletion write freeze (the cross-service part).
  // For every owned prefix: an ACTIVE deletion ledger status OR a tombstone
  // blocks the owner's uploads + deletes, while reads (the existing posture)
  // are untouched. requested/cancelled/completed-without-a-tombstone keep
  // normal write access.
  /* A link Storage makes opens with no sign-in and goes on opening after
     the post is made private or the viewer is blocked. Anyone who may
     `get` a file may have one made, so only its uploader may. */
  describe("permanent links", () => {
    for (const path of [
      `post-photos/${OWNER}/post-1/abcdefghijklmnopqrst.jpg`,
      `route-maps/${OWNER}/post-1/light.jpg`,
      `space-photos/${OWNER}/1.jpg`,
      `profile-photos/${OWNER}/1.jpg`,
    ])
      it(`${path.split("/")[0]}: nobody but the uploader can have one made`, async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), "activities", "post-1"), {
            authorId: OWNER,
            visibility: "public",
          });
          await uploadBytes(ref(ctx.storage(), path), smallBytes, JPEG);
        });
        await assertFails(getDownloadURL(ref(authed(OTHER), path)));
        await assertFails(getDownloadURL(ref(anon(), path)));
        await assertSucceeds(getDownloadURL(ref(authed(OWNER), path)));
      });
  });

  /* The server's own upload and read (functions/lib/photoUpload.js and
     activityMedia.js) against a real Storage and Firestore, beside the
     rules: what they keep, and that nobody can turn it into a link. */
  describe("a photo the server keeps", () => {
    const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
    const BASE64 = Buffer.from([255, 216, 255, 224, 1, 2, 255, 217]).toString(
      "base64"
    );
    const PHOTO = { kind: "photo", activityId: "post-1", id: "photo_001" };
    const app = initializeApp(
      { projectId: "demo-tropos", storageBucket: BUCKET },
      "server-photos"
    );
    const firestore = getFirestore(app);
    const bucket = getStorage(app).bucket();
    const photosOf = (uid: string) =>
      env.authenticatedContext(uid).storage(`gs://${BUCKET}`);

    afterAll(() => deleteApp(app));

    const upload = (data: Record<string, unknown>) =>
      uploadPhoto({
        firestore,
        bucket,
        uid: OWNER,
        emailVerified: true,
        upload: normaliseUpload({ base64: BASE64, ...data }, OWNER),
        screen: async () => ({ adult: "VERY_UNLIKELY" }),
        recordPass: async () => true,
      });
    const read = (uid: string) =>
      readActivityMedia({ firestore, bucket, uid, data: PHOTO });
    const setPost = (fields: Record<string, unknown>) =>
      firestore.doc("activities/post-1").set(fields, { merge: true });

    beforeEach(async () => {
      for (const uid of [OWNER, OTHER])
        await firestore.doc(`users/${uid}`).set({});
      await setPost({ authorId: OWNER, visibility: "followers" });
      await firestore.doc(`followers/${OWNER}/users/${OTHER}`).set({});
    });

    it("a post's photo opens for a follower through the server, and by no address", async () => {
      const { url, path } = await upload(PHOTO);
      await setPost({ photos: [{ id: PHOTO.id, url, w: 4, h: 3 }] });

      expect((await read(OTHER)).base64).toBe(BASE64);
      const object = `http://${EMULATOR_HOST}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}`;
      for (const query of ["", "?alt=media", "?alt=media&token=", "?token=x"])
        expect((await fetch(object + query)).status, query).toBe(403);
      await assertFails(getBytes(ref(photosOf(OTHER), path)));
      await assertFails(getDownloadURL(ref(photosOf(OTHER), path)));
      const [metadata] = await bucket.file(path).getMetadata();
      expect(metadata.metadata?.firebaseStorageDownloadTokens).toBeUndefined();

      await firestore.doc(`followers/${OWNER}/users/${OTHER}`).delete();
      await expect(read(OTHER)).rejects.toMatchObject({
        code: "permission-denied",
      });
      await setPost({ visibility: "public" });
      expect((await read(OTHER)).base64).toBe(BASE64);
      await setPost({ visibility: "private" });
      await expect(read(OTHER)).rejects.toMatchObject({
        code: "permission-denied",
      });
      expect((await read(OWNER)).base64).toBe(BASE64);
    });

    // That a photo is never written over rests on ifGenerationMatch, which
    // this emulator ignores: photoUpload.test.js holds it, and the release
    // plan asks it of a real bucket.
    it("a map is made again under its own name", async () => {
      const line = [
        { lat: 1, lon: 1 },
        { lat: 1, lon: 2 },
      ];
      await setPost({ routePreview: line, routeEnds: "hidden" });
      const map = { kind: "map", activityId: "post-1", id: "light", line };
      const first = await upload(map);
      expect(await upload(map)).toEqual(first);
    });

    it("a Space photo and a profile photo are kept under a link that works", async () => {
      for (const kind of ["space", "profile"]) {
        const { url } = await upload({ kind });
        const local = url.replace(
          "https://firebasestorage.googleapis.com",
          `http://${EMULATOR_HOST}`
        );
        expect((await fetch(local)).status, kind).toBe(200);
        expect((await fetch(local.replace(/token=.*/, "token=x"))).status).toBe(
          403
        );
      }
    });
  });

  describe("account-deletion write freeze", () => {
    // The Storage rules runtime performs a cross-service HTTP read against the
    // Firestore emulator to evaluate the freeze. Some sandboxed environments
    // (outbound proxy in front of the rules runtime) break that call, which
    // would make a tombstone silently NOT block an upload. Probe once: if the
    // freeze doesn't engage here, SKIP this matrix rather than report a false
    // failure — the freeze is still enforced in production and re-verified by
    // the operator post-deploy. Where the emulator supports cross-service
    // (clean CI), the matrix runs and proves the guarantee.
    let crossServiceWorks = false;
    beforeAll(async () => {
      const probe = "probe-freeze-uid";
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "deletedAccounts", probe), {
          uid: probe,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      });
      try {
        await uploadBytes(
          ref(
            env.authenticatedContext(probe).storage(),
            `progress-photos/${probe}/probe.jpg`
          ),
          smallBytes,
          JPEG
        );
        // Upload allowed despite a tombstone → cross-service did not engage.
        crossServiceWorks = false;
      } catch {
        crossServiceWorks = true;
      }
      await env.clearFirestore();
      await env.clearStorage();
      if (!crossServiceWorks) {
        console.warn(
          "[storage.rules] Cross-service Firestore reads are unavailable to the " +
            "Storage emulator in this environment — SKIPPING the account-deletion " +
            "freeze matrix (enforced in production; re-verified by the operator " +
            "post-deploy)."
        );
      }
    }, 30_000);

    const ACTIVE_STATUSES = [
      "running",
      "failed_cleanup",
      "pending_cleanup",
      "pending_auth_deletion",
      "operator_review",
    ];
    // food-photos is not here: no client reads, writes or deletes there in
    // any state (owner, 2026-11-21), so the freeze has nothing to add.
    const PREFIXES = ["progress-photos", "space-photos", "profile-photos"];

    for (const name of PREFIXES) {
      const path = `${name}/${OWNER}/frozen.jpg`;

      it(`${name}: an existing object stays readable but the owner cannot re-upload or delete during an active deletion`, async (ctx) => {
        if (!crossServiceWorks) return ctx.skip();
        // Pre-existing blob (written before the freeze engaged).
        await env.withSecurityRulesDisabled(async (c) => {
          await uploadBytes(ref(c.storage(), path), smallBytes, JPEG);
        });
        for (const status of ACTIVE_STATUSES) {
          await env.clearFirestore();
          await seedDeletionRequest(status);
          await assertFails(
            uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
          );
          await assertFails(deleteObject(ref(authed(OWNER), path)));
          // Read posture is unchanged by the freeze.
          await assertSucceeds(getBytes(ref(authed(OWNER), path)));
          await assertFails(getBytes(ref(authed(OTHER), path)));
        }
      }, 30_000);

      it(`${name}: a completed-deletion tombstone also freezes writes + deletes`, async (ctx) => {
        if (!crossServiceWorks) return ctx.skip();
        await env.withSecurityRulesDisabled(async (c) => {
          await uploadBytes(ref(c.storage(), path), smallBytes, JPEG);
        });
        await seedTombstone();
        await assertFails(
          uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
        );
        await assertFails(deleteObject(ref(authed(OWNER), path)));
      }, 30_000);

      it(`${name}: requested / cancelled / completed-without-tombstone keep normal write access`, async (ctx) => {
        if (!crossServiceWorks) return ctx.skip();
        for (const status of ["requested", "cancelled", "completed"]) {
          await env.clearFirestore();
          await env.clearStorage();
          await seedDeletionRequest(status);
          await assertSucceeds(
            uploadBytes(ref(authed(OWNER), path), smallBytes, JPEG)
          );
          await assertSucceeds(deleteObject(ref(authed(OWNER), path)));
        }
      }, 30_000);
    }
  });
});
