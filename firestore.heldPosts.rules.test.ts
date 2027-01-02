/**
 * A feed post held until the server has read it, against the real rules
 * engine (App Review 1.2, functions/lib/heldPosts.js).
 *
 * The app may write a post private with the audience it asks for. Only the
 * server gives it that audience, so these hold the three things the filter
 * stands on: a held post is read by its author alone, no client can hold
 * one in a shape that is already shown, and no client can touch the request
 * afterwards.
 *
 * Run: `npm run test:rules`. Skipped when FIRESTORE_EMULATOR_HOST is unset,
 * a hard failure when CI sets REQUIRE_FIRESTORE_EMULATOR=1. The projectId
 * is this suite's own: the rules suites run in parallel workers against one
 * emulator, and a shared id lets one file's clearFirestore() wipe another's
 * seeds.
 */
import { describe, it, beforeAll, afterAll, beforeEach } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (process.env.REQUIRE_FIRESTORE_EMULATOR === "1" && !EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is required when REQUIRE_FIRESTORE_EMULATOR=1."
  );
}
const suite = EMULATOR_HOST ? describe : describe.skip;

const PROJECT_ID = "tropos-held-posts-rules-test";
const AUTHOR = "author-uid";
const RESTRICTED = "restricted-uid";
const FOLLOWER = "follower-uid";
const STRANGER = "stranger-uid";

suite("firestore.rules — a post held until it is read", () => {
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

  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), data);
    });

  beforeEach(async () => {
    await env.clearFirestore();
    await seed(`followers/${AUTHOR}/users/${FOLLOWER}`, {});
    await seed(`globalRestrictedUids/${RESTRICTED}`, { uid: RESTRICTED });
  });

  const db = (uid: string, verified = true): Firestore =>
    env
      .authenticatedContext(uid, { email_verified: verified })
      .firestore() as unknown as Firestore;

  const held = (uid: string, fields: Record<string, unknown> = {}) => ({
    authorId: uid,
    authorName: "Alex",
    type: "run",
    visibility: "private",
    requestedVisibility: "followers",
    createdAt: serverTimestamp(),
    kudosCount: 0,
    commentCount: 0,
    ...fields,
  });

  const create = (uid: string, fields = {}, verified = true) =>
    setDoc(doc(db(uid, verified), "activities", "p1"), held(uid, fields));

  it.each(["public", "followers"])(
    "takes a post asking for %s",
    async (requestedVisibility) => {
      await assertSucceeds(create(AUTHOR, { requestedVisibility }));
    }
  );

  it("refuses a request in any other shape", async () => {
    for (const requestedVisibility of ["private", "everyone", "", null, 1, []])
      await assertFails(create(AUTHOR, { requestedVisibility }));
    // Held means private: one already shown is not waiting for anything.
    for (const visibility of ["public", "followers"]) {
      await assertFails(create(AUTHOR, { visibility }));
      // And a create that skips the hold entirely, with no request.
      await assertFails(
        setDoc(doc(db(AUTHOR), "activities", "p1"), {
          ...withoutRequest(held(AUTHOR)),
          visibility,
        })
      );
    }
  });

  it("holds a post to what every public post is held to", async () => {
    await assertFails(create(RESTRICTED));
    await assertFails(create(AUTHOR, {}, false));
    // The restricted account keeps its own private posts.
    await assertSucceeds(
      setDoc(
        doc(db(RESTRICTED), "activities", "mine"),
        withoutRequest(held(RESTRICTED))
      )
    );
  });

  it("is read by its author alone while it waits", async () => {
    await seed("activities/p1", held(AUTHOR));
    await assertSucceeds(getDoc(doc(db(AUTHOR), "activities/p1")));
    for (const uid of [FOLLOWER, STRANGER]) {
      await assertFails(getDoc(doc(db(uid), "activities/p1")));
      await assertFails(
        getDocs(
          query(
            collection(db(uid), "activities"),
            where("requestedVisibility", "==", "followers")
          )
        )
      );
    }
  });

  it("no client changes, adds or takes off the request", async () => {
    await seed("activities/p1", held(AUTHOR));
    const mine = doc(db(AUTHOR), "activities/p1");
    await assertFails(updateDoc(mine, { requestedVisibility: "public" }));
    await assertFails(updateDoc(mine, { requestedVisibility: deleteField() }));
    await assertFails(
      updateDoc(mine, {
        visibility: "public",
        requestedVisibility: deleteField(),
      })
    );
    await seed("activities/p2", withoutRequest(held(AUTHOR)));
    await assertFails(
      updateDoc(doc(db(AUTHOR), "activities/p2"), {
        requestedVisibility: "public",
      })
    );
  });

  it("its author can still take it back", async () => {
    await seed("activities/p1", held(AUTHOR));
    await assertSucceeds(deleteDoc(doc(db(AUTHOR), "activities/p1")));
  });
});

function withoutRequest(post: Record<string, unknown>) {
  const { requestedVisibility: _request, ...rest } = post;
  return rest;
}
