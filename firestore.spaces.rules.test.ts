/**
 * Firestore rules unit tests — Community Spaces (Spc1 PR1).
 *
 * Pins the spaces/{id}/members + posts contract:
 *   - membership is self-owned and only for KNOWN space ids
 *   - posting requires membership; body allowlist + caps enforced
 *   - likeCount/commentCount are server-owned (must start neutral)
 *   - official / pinned are unforgeable without system/config.officialUids
 *   - officials can pin and moderate-delete; ordinary users cannot
 *   - the spaces/{id} parent path is fully denied
 *   - a race's plan-group count (raceCohorts/{id}) is read by anyone
 *     signed in and written by no client
 *   - a Space's members' sessions (spaces/{id}/sessions) and its week
 *     (spaces/{id}/weeks) are read by anyone signed in and written by no
 *     client; a member's week credit (users/{uid}/spaceWeeks) is read and
 *     written by no client, its owner included (Run27 call 11)
 *
 * Same emulator-gated harness as firestore.rules.test.ts: skips when
 * FIRESTORE_EMULATOR_HOST is unset; REQUIRE_FIRESTORE_EMULATOR=1 turns
 * that into a hard error for CI lanes.
 */
import { SPACE_DEFS } from "./src/features/spaces/spaceDefs";
import { DISPLAY_NAME_MAX } from "./src/lib/displayName";
import { describe, expect, it, beforeAll, afterAll, beforeEach } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  deleteField,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  where,
} from "firebase/firestore";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const REQUIRE_EMULATOR = process.env.REQUIRE_FIRESTORE_EMULATOR === "1";
if (REQUIRE_EMULATOR && !EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

const MEMBER = "member-uid";
const OTHER = "other-uid";
const OFFICIAL = "official-uid";
const SPACE = "womens-running";
/* NOT the same id as firestore.rules.test.ts — vitest runs the two
   files in parallel workers against one emulator, and a shared
   projectId means one file's clearFirestore() wipes the other's
   seeds mid-test. Distinct id = distinct data plane. */
const PROJECT_ID = "tropos-spaces-rules-test";
const RACE_DEFS = SPACE_DEFS.filter((def) => def.kind === "race");
/** Token claims. Space posts are public content and require
 *  `email_verified`, so the shared context helper carries the verified
 *  claim by default — each post test then asserts the rule it names, not
 *  the gate. Membership never reads the claim; carrying it is harmless. */
const VERIFIED = { email_verified: true };
const UNVERIFIED = { email_verified: false };

/* Every value a client legitimately writes to a photo field — Storage
   download URL, Google OAuth CDN, Apple OAuth CDN — and the shapes that
   must never reach a stranger's <img src>: arbitrary host, suffix-phishing
   host, http downgrade, non-http schemes, and a 2049-char value on an
   allowed origin (the size cap). */
const ALLOWED_PHOTO_URLS = [
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/space-photos%2Fmember-uid%2Fp1.jpg?alt=media",
  "https://lh3.googleusercontent.com/a/ACg8ocIabcdefg=s96-c",
  "https://appleid.cdn-apple.com/static/bin/avatar/123.jpg",
];
const REJECTED_PHOTO_URLS = [
  "https://pixel-tracker.example/pixel?uid=victim",
  // Another Firebase project's bucket: the same host, someone else's logs.
  "https://firebasestorage.googleapis.com/v0/b/attacker.appspot.com/o/pixel.jpg",
  "https://lh3.googleusercontent.com.evil.com/a/x",
  "http://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/y.jpg",
  "javascript:alert(1)",
  "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
  "https://firebasestorage.googleapis.com/" + "a".repeat(2010),
  // A browser resolves the dot segments before it fetches: this loads
  // from another project's bucket.
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.appspot.com/o/../../attacker-proj.appspot.com/o/pixel.png?alt=media",
  // This project's bucket, a folder the photo screen never checks.
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/progress-photos%2Fmember-uid%2Fx.jpg?alt=media",
  // Google's host, a shared Google Photos image rather than an avatar.
  "https://lh3.googleusercontent.com/pw/AP1GczSynthetic=w600",
];

suite("firestore.rules — community spaces", () => {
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
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `users/${MEMBER}/public/profile`), {
        displayName: "Test",
      });
    });
  });

  const db = (uid: string, claims: Record<string, unknown> = VERIFIED) =>
    env.authenticatedContext(uid, claims).firestore();

  const join = (uid: string, space = SPACE, client = db(uid)) =>
    setDoc(doc(client, `spaces/${space}/members/${uid}`), {
      joinedAt: serverTimestamp(),
      displayName: "Test",
      uid,
    });

  /** Admin-seed a membership so post tests don't depend on the join rule. */
  const seedMember = (uid: string, space = SPACE) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `spaces/${space}/members/${uid}`), {
        joinedAt: serverTimestamp(),
      });
    });

  const seedOfficialConfig = () =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "system/config"), {
        officialUids: [OFFICIAL],
      });
    });

  const validPost = (uid: string) => ({
    authorId: uid,
    authorName: "Test",
    body: "First run of the block done — legs are toast.",
    likeCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
  });

  describe("parent doc", () => {
    it("denies read and write on spaces/{id} itself", async () => {
      await assertFails(getDoc(doc(db(MEMBER), `spaces/${SPACE}`)));
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}`), { name: "squat" })
      );
    });
  });

  describe("membership", () => {
    it(
      "accepts each catalogue race for joining, posting and leaving",
      async () => {
        /* One client for the whole loop. Every `db()` call builds a fresh
           Firestore instance with its own connection, and three of those
           per race outgrew vitest's default budget as the catalogue grew.
           Measured: a shared instance takes about a third of the time;
           overlapping the races on top of that bought nothing, because
           the emulator evaluates rules one request at a time. The budget
           below grows with the catalogue for the same reason — the work
           here is linear in it. A failure names its race. */
        const asMember = db(MEMBER);
        for (const race of RACE_DEFS) {
          try {
            await assertSucceeds(join(MEMBER, race.id, asMember));
            await assertSucceeds(
              setDoc(
                doc(asMember, `spaces/${race.id}/posts/test-post`),
                validPost(MEMBER)
              )
            );
            await assertSucceeds(
              deleteDoc(doc(asMember, `spaces/${race.id}/members/${MEMBER}`))
            );
          } catch (err) {
            throw new Error(`${race.id}: ${(err as Error).message}`);
          }
        }
      },
      5_000 + RACE_DEFS.length * 200
    );

    it("user joins and leaves a known space", async () => {
      await assertSucceeds(join(MEMBER));
      await assertSucceeds(
        deleteDoc(doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`))
      );
    });

    it("rejects joining an UNKNOWN space id", async () => {
      await assertFails(join(MEMBER, "totally-made-up-space"));
    });

    it("rejects writing someone else's membership", async () => {
      await assertFails(
        setDoc(doc(db(OTHER), `spaces/${SPACE}/members/${MEMBER}`), {
          joinedAt: serverTimestamp(),
        })
      );
    });

    it("rejects a mirrored uid that doesn't match the path", async () => {
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`), {
          joinedAt: serverTimestamp(),
          uid: OTHER,
        })
      );
    });

    it("rejects unexpected fields on the membership doc", async () => {
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`), {
          joinedAt: serverTimestamp(),
          role: "admin",
        })
      );
    });

    it("takes no joining date but now: not one ahead, past or a device's own", async () => {
      const ref = doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`);
      for (const joinedAt of [
        new Date("2099-01-01T00:00:00Z"),
        new Date("2020-01-01T00:00:00Z"),
        new Date(),
      ]) {
        await assertFails(setDoc(ref, { joinedAt, uid: MEMBER }));
      }
      await assertSucceeds(
        setDoc(ref, { joinedAt: serverTimestamp(), uid: MEMBER })
      );
      // Nor changed once they are in.
      await assertFails(
        setDoc(
          ref,
          { joinedAt: new Date("2099-01-01T00:00:00Z") },
          { merge: true }
        )
      );
    });

    it("rejects non-timestamp joinedAt and displayName mismatched from public/profile", async () => {
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`), {
          joinedAt: "a".repeat(2000),
          uid: MEMBER,
        })
      );
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`), {
          joinedAt: serverTimestamp(),
          displayName: "Unscreened Alias",
          uid: MEMBER,
        })
      );
    });

    it("join with a Storage or OAuth avatar succeeds; any other origin fails", async () => {
      // The roster renders every member's photoURL to every signed-in
      // viewer; useSpaceMembership copies profile.photoURL and omits the
      // field when there is none.
      const ref = doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`);
      for (const photoURL of ALLOWED_PHOTO_URLS) {
        await assertSucceeds(
          setDoc(ref, { joinedAt: serverTimestamp(), photoURL })
        );
        // Leave so the next iteration is a fresh join, not an update.
        await assertSucceeds(deleteDoc(ref));
      }
      for (const photoURL of [...REJECTED_PHOTO_URLS, 42]) {
        await assertFails(
          setDoc(ref, { joinedAt: serverTimestamp(), photoURL })
        );
      }
    }, 30_000);

    it("lists an account's own rows across every Space and circle, and no one else's", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        for (const [path, uid] of [
          [`spaces/${SPACE}/members/${MEMBER}`, MEMBER],
          [`goalSpaces/circle/members/${MEMBER}`, MEMBER],
          [`spaces/${SPACE}/members/${OTHER}`, OTHER],
          [`goalSpaces/theirs/members/${OTHER}`, OTHER],
        ])
          await setDoc(doc(ctx.firestore(), path), { uid });
      });
      const all = collectionGroup(db(MEMBER), "members");
      const mine = await assertSucceeds(
        getDocs(query(all, where("uid", "==", MEMBER)))
      );
      expect(mine.docs.map((d) => d.ref.path).sort()).toEqual([
        `goalSpaces/circle/members/${MEMBER}`,
        `spaces/${SPACE}/members/${MEMBER}`,
      ]);
      await assertFails(getDocs(query(all, where("uid", "==", OTHER))));
      await assertFails(getDocs(all));
      await assertFails(
        getDocs(
          query(
            collectionGroup(
              env.unauthenticatedContext().firestore(),
              "members"
            ),
            where("uid", "==", MEMBER)
          )
        )
      );
      // A circle's whole list still needs a place in that circle.
      await assertFails(
        getDocs(collection(db(MEMBER), "goalSpaces", "theirs", "members"))
      );
    });

    it("denies direct client updates on membership docs (identityResync owns updates)", async () => {
      await seedMember(MEMBER);
      const ref = doc(db(MEMBER), `spaces/${SPACE}/members/${MEMBER}`);
      await assertFails(updateDoc(ref, { displayName: "Renamed Directly" }));
      await assertFails(updateDoc(ref, { photoURL: ALLOWED_PHOTO_URLS[1] }));
      await assertFails(updateDoc(ref, { photoURL: REJECTED_PHOTO_URLS[0] }));
    });
  });

  describe("posts — create", () => {
    it("member creates a valid text post", async () => {
      await seedMember(MEMBER);
      await assertSucceeds(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), validPost(MEMBER))
      );
    });

    it("NON-member cannot post", async () => {
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), validPost(MEMBER))
      );
    });

    it("cannot post as someone else", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), validPost(OTHER))
      );
    });

    describe("the attached session", () => {
      /* The composer's snapshot (spacePostSnapshot), served to every viewer of the
         Space. The rule checked only `is map`, which took 500 KB of anything. */
      const run = {
        type: "run",
        distance: 10200,
        avgPace: 312,
        duration: 3180,
        elevationGain: 42,
        routePreview: Array.from({ length: 40 }, (_, i) => ({
          lat: 51.5 + i / 1000,
          lon: -0.12,
        })),
      };
      const lift = {
        type: "workout",
        totalVolume: 8200,
        exerciseCount: 5,
        muscleGroups: ["squat", "hinge"],
        duration: 3600,
        leadExerciseId: "back-squat",
      };
      const post = (activity: Record<string, unknown>) => ({
        ...validPost(MEMBER),
        activity,
      });

      it("accepts the run and lift snapshots the composer sends", async () => {
        await seedMember(MEMBER);
        await assertSucceeds(
          setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/run`), post(run))
        );
        await assertSucceeds(
          setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/lift`), post(lift))
        );
      });

      it("takes a circuit's mark on a workout only, and only as true (Circ1)", async () => {
        await seedMember(MEMBER);
        const circuit = {
          type: "workout",
          totalVolume: 0,
          exerciseCount: 5,
          muscleGroups: [],
          duration: 600,
          leadExerciseId: "bodyweight-squat",
          circuit: true,
        };
        await assertSucceeds(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/circuit`),
            post(circuit)
          )
        );
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/circuit-run`),
            post({ ...run, circuit: true })
          )
        );
        for (const [i, mark] of [false, "yes", 1, { moves: 5 }].entries())
          await assertFails(
            setDoc(
              doc(db(MEMBER), `spaces/${SPACE}/posts/circuit-bad-${i}`),
              post({ ...circuit, circuit: mark })
            )
          );
      });

      it("refuses a field the snapshot does not have, or a type it cannot be", async () => {
        await seedMember(MEMBER);
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p1`),
            post({ ...run, blob: "x".repeat(1000) })
          )
        );
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p2`),
            post({ ...run, type: "swim" })
          )
        );
        await assertFails(
          setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p3`), post({}))
        );
      });

      it("refuses a figure that is not a number in range, or a pace as text", async () => {
        // Only the map's keys were checked: `avgPace: <1 MB>` passed. A
        // pace's text, which older builds posted, is refused too (Compat1).
        await seedMember(MEMBER);
        for (const [i, activity] of [
          { ...run, avgPace: "x".repeat(1_000_000) },
          { ...run, avgPace: "x".repeat(17) },
          { ...run, avgPace: "5:12" },
          { ...run, avgPace: "5:12 /km" },
          { ...run, avgPace: ["5:12"] },
          { ...run, distance: "x".repeat(1000) },
          { ...run, distance: -1 },
          { ...run, duration: 86401 },
          { ...run, elevationGain: "42" },
          { ...lift, totalVolume: "8200" },
          { ...lift, exerciseCount: 201 },
          { ...lift, duration: [3600] },
        ].entries()) {
          await assertFails(
            setDoc(
              doc(db(MEMBER), `spaces/${SPACE}/posts/bad-${i}`),
              post(activity)
            )
          );
        }
      }, 30_000);

      it("refuses a muscle list past 600 characters, or one that is not text", async () => {
        await seedMember(MEMBER);
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p1`),
            post({
              ...lift,
              muscleGroups: Array.from({ length: 20 }, () => "x".repeat(31)),
            })
          )
        );
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p2`),
            post({ ...lift, muscleGroups: [{ big: "x".repeat(9000) }] })
          )
        );
      });

      it("refuses a route, a muscle list or a lead name past its size", async () => {
        await seedMember(MEMBER);
        const route = Array.from({ length: 101 }, () => ({ lat: 0, lon: 0 }));
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p1`),
            post({ ...run, routePreview: route })
          )
        );
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p2`),
            post({
              ...lift,
              muscleGroups: Array.from({ length: 21 }, () => "x"),
            })
          )
        );
        await assertFails(
          setDoc(
            doc(db(MEMBER), `spaces/${SPACE}/posts/p3`),
            post({ ...lift, leadExerciseId: "x".repeat(201) })
          )
        );
      });
    });

    it("refuses a createdAt that is not the server's time", async () => {
      // The Space lists its posts newest first by it.
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          createdAt: new Date("2099-01-01T00:00:00Z"),
        })
      );
    });

    it("rejects forged likeCount / commentCount", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          likeCount: 9000,
        })
      );
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p2`), {
          ...validPost(MEMBER),
          commentCount: 12,
        })
      );
    });

    it("ordinary member cannot claim official or pinned", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          official: true,
        })
      );
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p2`), {
          ...validPost(MEMBER),
          pinned: true,
        })
      );
      // …but explicitly-false values are fine.
      await assertSucceeds(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p3`), {
          ...validPost(MEMBER),
          official: false,
          pinned: false,
        })
      );
    });

    it("official uid (system/config) can post pinned Team posts", async () => {
      await seedOfficialConfig();
      await seedMember(OFFICIAL);
      await assertSucceeds(
        setDoc(doc(db(OFFICIAL), `spaces/${SPACE}/posts/p1`), {
          ...validPost(OFFICIAL),
          official: true,
          pinned: true,
          title: "Introduce yourself!",
        })
      );
    });

    it("rejects an over-cap body and unknown fields", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          body: "x".repeat(4001),
        })
      );
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p2`), {
          ...validPost(MEMBER),
          evil: "field",
        })
      );
    });

    it("rejects posting into an unknown space id even as a member there", async () => {
      await seedMember(MEMBER, "made-up");
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/made-up/posts/p1`), validPost(MEMBER))
      );
    });

    it("authorPhotoURL and photoUrl must sit on an allowed origin", async () => {
      // Both render to every signed-in viewer in SpacePostCard — the
      // avatar through Avatar, the attached photo as a bare <img src>.
      // The composer writes profile.photoURL and the Storage download URL
      // respectively, and omits each when there is none.
      await seedMember(MEMBER);
      const ref = (id: string) =>
        doc(db(MEMBER), `spaces/${SPACE}/posts/${id}`);
      await assertSucceeds(
        setDoc(ref("ok"), {
          ...validPost(MEMBER),
          authorPhotoURL: ALLOWED_PHOTO_URLS[1],
          photoUrl: ALLOWED_PHOTO_URLS[0],
        })
      );
      for (const [i, bad] of [...REJECTED_PHOTO_URLS, 42].entries()) {
        await assertFails(
          setDoc(ref(`bad-author-${i}`), {
            ...validPost(MEMBER),
            authorPhotoURL: bad,
          })
        );
        await assertFails(
          setDoc(ref(`bad-photo-${i}`), { ...validPost(MEMBER), photoUrl: bad })
        );
      }
    }, 30_000);

    it("the attached photo is the author's own Space upload and nothing else", async () => {
      // The composer uploads to space-photos/{uid}/ and the photo screen
      // checks that folder. An avatar host, a profile photo or another
      // member's Space photo is not a photo this post uploaded.
      await seedMember(MEMBER);
      const ref = (id: string) =>
        doc(db(MEMBER), `spaces/${SPACE}/posts/${id}`);
      const BUCKET =
        "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/";
      await assertSucceeds(
        setDoc(ref("own"), {
          ...validPost(MEMBER),
          photoUrl: `${BUCKET}space-photos%2F${MEMBER}%2F1714521600000.jpg?alt=media&token=t`,
        })
      );
      for (const [i, photoUrl] of [
        `${BUCKET}space-photos%2F${OTHER}%2F1.jpg?alt=media`,
        `${BUCKET}profile-photos%2F${MEMBER}%2F1.jpg?alt=media`,
        `${BUCKET}space-photos%2F${MEMBER}%2F1.jpg/../../../x.jpg`,
        ALLOWED_PHOTO_URLS[1],
        ALLOWED_PHOTO_URLS[2],
      ].entries()) {
        await assertFails(
          setDoc(ref(`not-own-${i}`), { ...validPost(MEMBER), photoUrl })
        );
      }
    }, 30_000);
  });

  describe("posts — email verification gate", () => {
    it("the same valid post is refused when email_verified is false", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(
          doc(db(MEMBER, UNVERIFIED), `spaces/${SPACE}/posts/p1`),
          validPost(MEMBER)
        )
      );
      // Paired positive: the refusal above cannot be passing for an
      // unrelated reason if this identical post lands with the claim true.
      await assertSucceeds(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p2`), validPost(MEMBER))
      );
    });

    it("a token with no email_verified claim at all is refused", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(
          doc(db(MEMBER, {}), `spaces/${SPACE}/posts/p1`),
          validPost(MEMBER)
        )
      );
    });

    it("a member's name is capped at the display-name limit", async () => {
      const member = `spaces/${SPACE}/members/${MEMBER}`;
      const maxName = "a".repeat(DISPLAY_NAME_MAX);
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `users/${MEMBER}/public/profile`), {
          displayName: maxName,
        });
      });
      await assertFails(
        setDoc(doc(db(MEMBER), member), {
          joinedAt: serverTimestamp(),
          displayName: "a".repeat(DISPLAY_NAME_MAX + 1),
          uid: MEMBER,
        })
      );
      await assertSucceeds(
        setDoc(doc(db(MEMBER), member), {
          joinedAt: serverTimestamp(),
          displayName: maxName,
          uid: MEMBER,
        })
      );
    });

    it("joining a space is not content — an unverified account still joins", async () => {
      await assertSucceeds(
        setDoc(
          doc(db(MEMBER, UNVERIFIED), `spaces/${SPACE}/members/${MEMBER}`),
          {
            joinedAt: serverTimestamp(),
            displayName: "Test",
            uid: MEMBER,
          }
        )
      );
    });
  });

  describe("posts — update / delete", () => {
    const seedPost = (authorId: string, extra: Record<string, unknown> = {}) =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `spaces/${SPACE}/posts/p1`), {
          ...validPost(authorId),
          ...extra,
        });
      });

    /* The app edits a post through editSpacePostCallable, which reads the
       words first. Nothing here may become a way round it. */
    it("no author edits a post, in its words or its counters", async () => {
      await seedPost(MEMBER, { editedAt: new Date() });
      for (const change of [
        { body: "Edited body." },
        { title: "Edited" },
        { body: "Edited body.", editedAt: serverTimestamp() },
        { editedAt: serverTimestamp() },
        { editedAt: deleteField() },
      ])
        await assertFails(
          updateDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), change)
        );
      // Nor by writing the whole post again over itself.
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          body: "Rewritten.",
        })
      );
      await assertFails(
        updateDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          body: "Edited body.",
          title: "Edited",
        })
      );
      await assertFails(
        updateDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          likeCount: 5,
        })
      );
      await assertFails(
        updateDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          pinned: true,
        })
      );
    });

    it("non-author cannot edit or delete", async () => {
      await seedPost(MEMBER);
      await assertFails(
        updateDoc(doc(db(OTHER), `spaces/${SPACE}/posts/p1`), {
          body: "hijack",
        })
      );
      await assertFails(deleteDoc(doc(db(OTHER), `spaces/${SPACE}/posts/p1`)));
    });

    it("author deletes own post", async () => {
      await seedPost(MEMBER);
      await assertSucceeds(
        deleteDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`))
      );
    });

    it("nobody posts with the edited mark already on", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/posts/p1`), {
          ...validPost(MEMBER),
          editedAt: serverTimestamp(),
        })
      );
    });

    it("an official changes no one's words, their own included", async () => {
      await seedOfficialConfig();
      for (const author of [MEMBER, OFFICIAL]) {
        await seedPost(author);
        await assertFails(
          updateDoc(doc(db(OFFICIAL), `spaces/${SPACE}/posts/p1`), {
            body: "Reworded.",
            pinned: true,
          })
        );
      }
    });

    it("official can pin and moderate-delete another user's post", async () => {
      await seedOfficialConfig();
      await seedPost(MEMBER);
      await assertSucceeds(
        updateDoc(doc(db(OFFICIAL), `spaces/${SPACE}/posts/p1`), {
          pinned: true,
        })
      );
      await assertSucceeds(
        deleteDoc(doc(db(OFFICIAL), `spaces/${SPACE}/posts/p1`))
      );
    });

    it("without the config doc, nobody is official", async () => {
      await seedPost(MEMBER);
      await assertFails(
        updateDoc(doc(db(OFFICIAL), `spaces/${SPACE}/posts/p1`), {
          pinned: true,
        })
      );
    });
  });

  /* Plan groups (Soc15): raceCohorts/{spaceId} is how many people are
     training for a race, recounted by the server alone. A number that names
     no one, so anyone signed in reads it; a count a client could set would
     be a claim, so no client writes it, its own race's included. */
  describe("race cohorts (plan groups)", () => {
    const RACE = "manchester-marathon";
    const COHORT = `raceCohorts/${RACE}`;
    const seedCohort = () =>
      env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), COHORT), {
          count: 12,
          updatedAt: new Date(),
        });
      });

    it("anyone signed in reads a race's count", async () => {
      await seedCohort();
      await assertSucceeds(getDoc(doc(db(MEMBER), COHORT)));
      // Verification gates public content, not reading a number.
      await assertSucceeds(getDoc(doc(db(OTHER, UNVERIFIED), COHORT)));
    });

    it("a signed-out reader is refused", async () => {
      await seedCohort();
      await assertFails(
        getDoc(doc(env.unauthenticatedContext().firestore(), COHORT))
      );
    });

    it("no client creates, changes or deletes a count", async () => {
      await assertFails(
        setDoc(doc(db(MEMBER), COHORT), { count: 12, updatedAt: new Date() })
      );
      await seedCohort();
      await assertFails(updateDoc(doc(db(MEMBER), COHORT), { count: 500 }));
      await assertFails(
        setDoc(doc(db(MEMBER), COHORT), { count: 13 }, { merge: true })
      );
      await assertFails(deleteDoc(doc(db(MEMBER), COHORT)));
      // The refusals above are the rules', not a missing document: the
      // count is there, and unchanged.
      await env.withSecurityRulesDisabled(async (ctx) => {
        const snap = await getDoc(doc(ctx.firestore(), COHORT));
        if (snap.data()?.count !== 12)
          throw new Error("the seeded count changed");
      });
    });
  });
  /* Run27 call 11: a Space's members' sessions are routing rows the server
     writes, read by anyone signed in (the post itself is read on its own,
     under the activities rules); the Space's week is a figure that names no
     one, read by anyone signed in; a member's week credit has no client
     access at all. No client writes any of them, so none can put a post in
     a Space, keep one there, or move a week's figures. */
  describe("a Space's members' sessions and its week (Run27 call 11)", () => {
    const ROW = `spaces/${SPACE}/sessions/post-1`;
    const WEEK = `spaces/${SPACE}/weeks/2026-11-09`;
    const CREDIT = `users/${MEMBER}/spaceWeeks/${SPACE}_2026-11-09`;
    const seed = () =>
      env.withSecurityRulesDisabled(async (ctx) => {
        const admin = ctx.firestore();
        await setDoc(doc(admin, ROW), {
          activityId: "post-1",
          authorId: MEMBER,
          createdAt: new Date(),
        });
        await setDoc(doc(admin, WEEK), {
          weekKey: "2026-11-09",
          members: 38,
          sessions: 120,
          meters: 412000,
          updatedAt: new Date(),
        });
        await setDoc(doc(admin, CREDIT), {
          uid: MEMBER,
          spaceId: SPACE,
          weekKey: "2026-11-09",
          spaceWeek: `${SPACE}_2026-11-09`,
          sessions: 3,
          meters: 15000,
        });
      });

    it("anyone signed in reads a Space's rows, as a page, and its week", async () => {
      await seed();
      await assertSucceeds(
        getDocs(
          query(
            collection(db(OTHER), `spaces/${SPACE}/sessions`),
            orderBy("createdAt", "desc"),
            limit(20)
          )
        )
      );
      await assertSucceeds(getDoc(doc(db(OTHER), ROW)));
      await assertSucceeds(getDoc(doc(db(OTHER), WEEK)));
    });

    it("signed out, nobody reads them", async () => {
      await seed();
      const anon = env.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(anon, ROW)));
      await assertFails(getDoc(doc(anon, WEEK)));
    });

    it("no client writes a row, its own post's included", async () => {
      await seedMember(MEMBER);
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/sessions/post-2`), {
          activityId: "post-2",
          authorId: MEMBER,
          createdAt: new Date(),
        })
      );
      await seed();
      await assertFails(
        updateDoc(doc(db(MEMBER), ROW), { createdAt: new Date(2099, 0, 1) })
      );
      await assertFails(deleteDoc(doc(db(MEMBER), ROW)));
      await assertFails(deleteDoc(doc(db(OTHER), ROW)));
    });

    it("no client writes a Space's week", async () => {
      await seed();
      await assertFails(updateDoc(doc(db(MEMBER), WEEK), { members: 999 }));
      await assertFails(
        setDoc(doc(db(MEMBER), `spaces/${SPACE}/weeks/2026-11-16`), {
          weekKey: "2026-11-16",
          members: 5,
        })
      );
      await assertFails(deleteDoc(doc(db(MEMBER), WEEK)));
    });

    it("no client reads or writes a week credit, its owner included", async () => {
      await seed();
      for (const client of [db(MEMBER), db(OTHER)]) {
        await assertFails(getDoc(doc(client, CREDIT)));
        await assertFails(updateDoc(doc(client, CREDIT), { sessions: 50 }));
        await assertFails(deleteDoc(doc(client, CREDIT)));
      }
      await assertFails(
        setDoc(
          doc(db(MEMBER), `users/${MEMBER}/spaceWeeks/runners_2026-11-09`),
          {
            uid: MEMBER,
            sessions: 50,
          }
        )
      );
    });
  });
});
