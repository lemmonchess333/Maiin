/**
 * The app's callables, answered by their real handlers.
 *
 * The emulator rig serves Auth and Firestore, not Functions. A callable the
 * page sends goes to `127.0.0.1:5001` and fails as transport, and the app
 * carries on: a programme command waits in the outbox and nothing is saved.
 * A spec that taps Save, Skip or Start my plan has to answer the call.
 *
 * Each route here verifies the caller's ID token with the Admin SDK and runs
 * the handler `functions/index.js` exports, as `run(data, { auth })`, so the
 * write is the one production makes: its transaction, its allow-list, its
 * refusals. A refusal goes back to the page as the callable's error, which
 * the client handles as it does in production.
 *
 * The handlers run in this process, on its clock (`nodeClock.ts`): move it
 * with the page's.
 */
import type { Page, Route } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import {
  getFirestore,
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";
import { createRequire } from "node:module";
import { onRealClock, realNow } from "./nodeClock";

const require = createRequire(import.meta.url);

/** The callables the plan's screens send. */
export type PlanCallable =
  "completeOnboarding" | "configurePlan" | "applyProgramCommand";

/** The callables a Space's screens send. */
export type SpaceCallable =
  "publishSpacePostCallable" | "editSpacePostCallable";

/** The callables a Circle's screens send. */
export type CircleCallable = "createGoalSpace" | "joinGoalSpace";

/** The callables a post's photos and maps go through (`photoServer.ts`). */
export type PhotoCallable = "uploadPhoto" | "readActivityMedia";

/** The callables the moderation page sends. */
export type ModerationCallable =
  | "listPendingReports"
  | "listHiddenContent"
  | "listRestrictedUsers"
  | "listModerators"
  | "setModerator"
  | "resolveReport"
  | "decideHiddenContent"
  | "readReportedActivityMedia"
  | "liftRestriction"
  | "removeProfileIdentity";

export const PLAN_CALLABLES: readonly PlanCallable[] = [
  "completeOnboarding",
  "configurePlan",
  "applyProgramCommand",
];

interface CallableHandler {
  run: (
    data: unknown,
    context: { auth: { uid: string; token: unknown } }
  ) => Promise<unknown>;
}

/** The Admin SDK on the emulator, one app for the whole process. */
export function emulatorAdmin() {
  const app = getApps()[0] ?? initializeApp({ projectId: "demo-tropos" });
  return {
    auth: getAuth(app),
    db: deletesOnItsOwnClock(getFirestore(app)),
    Timestamp,
  };
}

const ownClockDeletes = new WeakSet<Firestore>();

/**
 * `recursiveDelete` on this one process-wide Firestore gives each call a
 * BulkWriter of its own. Left to itself it reuses one, whose rate limiter
 * remembers the time of its last request and throws ("Request time should
 * not be before the last token refill time") at an earlier one. A spec that
 * moves this process's clock (`openJourney`) then deletes leaves that time
 * days ahead or hours behind the next spec's, so the next spec's cleanup
 * threw, outside any try, by test order and the time of day. A writer of
 * its own reads one clock for the whole delete.
 */
function deletesOnItsOwnClock(db: Firestore): Firestore {
  if (ownClockDeletes.has(db)) return db;
  ownClockDeletes.add(db);
  const recursiveDelete = db.recursiveDelete.bind(db);
  db.recursiveDelete = async (ref, writer) => {
    if (writer) return recursiveDelete(ref, writer);
    const own = db.bulkWriter();
    try {
      await recursiveDelete(ref, own);
    } finally {
      await own.close();
    }
  };
  return db;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

/** What a callable sends back for a thrown error, as the Functions runtime
 *  sends it: an `HttpsError`'s code, message and details, with its HTTP
 *  status, or INTERNAL for anything else. The client SDK reads the body
 *  into the `FunctionsError` the app handles. */
function errorReply(error: unknown) {
  const e = error as {
    message?: string;
    details?: unknown;
    httpErrorCode?: { canonicalName?: string; status?: number };
  };
  const { canonicalName, status } = e.httpErrorCode ?? {};
  if (typeof canonicalName !== "string" || typeof status !== "number")
    return { status: 500, error: { status: "INTERNAL", message: "INTERNAL" } };
  return {
    status,
    error: {
      status: canonicalName,
      message: e.message ?? "",
      ...(e.details !== undefined ? { details: e.details } : {}),
    },
  };
}

/**
 * The caller's ID token, as the emulator verifies it. Against the emulator
 * the Admin SDK checks every token for revocation by its `auth_time`, and
 * the emulator's sign-up stamps that a moment before the account's
 * `validSince`: when a second ends between the two, every token from that
 * sign-in reads as revoked, though the emulator, which checks `iat`,
 * accepts it. Such a token is taken as the emulator takes it.
 */
async function verifiedCaller(bearer: string): Promise<DecodedIdToken> {
  const { auth } = emulatorAdmin();
  try {
    // The emulator mints tokens at the real time; checked against a moved
    // clock, every one would read as expired.
    return await onRealClock(() => auth.verifyIdToken(bearer));
  } catch (error) {
    if ((error as { code?: string }).code !== "auth/id-token-revoked")
      throw error;
    const claims = JSON.parse(
      Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString()
    ) as DecodedIdToken;
    const { tokensValidAfterTime } = await auth.getUser(claims.sub);
    if (
      tokensValidAfterTime !== undefined &&
      claims.iat * 1000 < new Date(tokensValidAfterTime).getTime()
    )
      throw error;
    return { ...claims, uid: claims.sub };
  }
}

function profileOf(uid: string) {
  return emulatorAdmin().db.doc(`users/${uid}`).get();
}

/**
 * A new account's first setup, dated on the journey's clock. The handler
 * stamps `onboardingCompletedAt` (and the sign-up stamped `createdAt`) with
 * a server timestamp, which the emulator resolves on the real clock, not
 * this process's moved one. A journey starting on the next Monday is 7
 * days ahead when it runs on a Monday, so the account would open on its
 * eighth day, its first week already over. Both stamps move by the gap
 * between the two clocks, as if the emulator's clock had moved with the
 * journey's: what happened at a real time happened then on the journey's,
 * and a spec that spaced them (setup days after sign-up) keeps its space.
 * Written before the reply, so the profile the app reads next has it.
 */
async function startOnTheJourneysClock(uid: string): Promise<void> {
  const gap = Date.now() - realNow();
  const ref = emulatorAdmin().db.doc(`users/${uid}`);
  const profile = (await ref.get()).data() ?? {};
  const moved: Record<string, Timestamp> = {};
  for (const field of ["createdAt", "onboardingCompletedAt"]) {
    const at = profile[field];
    if (at instanceof Timestamp)
      moved[field] = Timestamp.fromMillis(at.toMillis() + gap);
  }
  if (Object.keys(moved).length > 0) await ref.update(moved);
}

async function answer(route: Route, name: string, handler: CallableHandler) {
  if (route.request().method() === "OPTIONS") {
    await route.fulfill({ status: 204, headers: CORS });
    return;
  }
  const bearer = (route.request().headers().authorization ?? "").replace(
    /^Bearer /,
    ""
  );
  const token = await verifiedCaller(bearer);
  try {
    const firstSetup =
      name === "completeOnboarding" &&
      !(await profileOf(token.uid)).get("onboardingCompletedAt");
    const result = await handler.run(route.request().postDataJSON().data, {
      auth: { uid: token.uid, token },
    });
    if (firstSetup) await startOnTheJourneysClock(token.uid);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify({ result }),
    });
  } catch (error) {
    const reply = errorReply(error);
    // A refusal is the handler's answer, and a spec may expect one; the
    // log says which, for the one that didn't.
    console.log(
      `[realCallables] ${name}: ${reply.error.status} ${(error as Error)?.message ?? ""}`
    );
    await route.fulfill({
      status: reply.status,
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify({ error: reply.error }),
    });
  }
}

/**
 * Routes the page's calls to `names` into their real handlers. Call before
 * the page sends the first one; the routes last for the page's life.
 */
export async function routeRealCallables(
  page: Page,
  names: readonly (
    | PlanCallable
    | SpaceCallable
    | PhotoCallable
    | ModerationCallable
    | CircleCallable
  )[] = PLAN_CALLABLES
): Promise<void> {
  const exported = require("../../functions/index.js") as Record<
    string,
    CallableHandler
  >;
  for (const name of names) {
    const handler = exported[name];
    if (!handler || typeof handler.run !== "function")
      throw new Error(`functions/index.js exports no callable "${name}"`);
    await page.route(`**/demo-tropos/us-central1/${name}`, (route) =>
      answer(route, name, handler)
    );
  }
}
