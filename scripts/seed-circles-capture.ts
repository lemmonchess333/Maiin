#!/usr/bin/env node
/**
 * Circles capture seed — provisions a DEDICATED capture user with one
 * Circle of four in the middle of its week, so the capture rig can
 * screenshot its row and its sheet in light + dark.
 *
 * A separate user (NOT e2e-test@) on purpose: the main seeded user
 * must stay circle-less — the "circles cold-start" capture documents
 * the EmptyState every launch user sees, and Playwright runs spec
 * files in parallel, so mutating the shared user's circles would race
 * that capture.
 *
 * Seeds server-shaped docs directly (Admin SDK bypasses rules — the
 * same trust boundary the callables occupy): the space, its members with
 * their weeks (functions/lib/circleWeeks.js), and the journey link. Maya
 * trained today, so there is a cheer to give; Sam has asked for a push;
 * Priya keeps her days to herself. The user's own week is counted by the
 * app from the lifts seeded with them.
 *
 * A second capture user owns a Circle of one whose invite code has
 * expired, so the large-text and axe captures can open the invite sheets
 * at "Make a new code"; the first user's code is live.
 *
 * Idempotent: deterministic doc ids; re-runs overwrite.
 *
 * Operator setup (same as seed-e2e-user.ts):
 *   firebase emulators:start --only auth,firestore
 *   export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
 *   export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
 *   GCLOUD_PROJECT=demo-tropos npm run seed:circles
 */
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { assertEmulatorEnvOrExit } from "../e2e/helpers/emulator";
import { localDateString, localWeekKey } from "../src/lib/dateHelpers";
import { weekDays } from "../src/lib/weekRuns";
import { seededHealthConsent } from "../e2e/helpers/healthConsent";

assertEmulatorEnvOrExit();

export const CIRCLES_CAPTURE_USER = {
  email: "circles-capture@tropos.test",
  password: "test-password-123",
  displayName: "Circle Tester",
} as const;

export const CIRCLES_EXPIRED_CODE_USER = {
  email: "circles-expired-capture@tropos.test",
  password: "test-password-123",
  displayName: "Code Expired",
} as const;

const PARTNER_UID = "capture-maya";
const ASKING_UID = "capture-sam";
const PRIVATE_UID = "capture-priya";
const SPACE_ID = "capture-circle-1";
const EXPIRED_SPACE_ID = "capture-circle-expired";

const PROJECT_ID = process.env.GCLOUD_PROJECT || "adaptive-fitness-af8bb";
if (!getApps().length) initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

async function ensureUser(account: {
  email: string;
  password: string;
  displayName: string;
}): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(account.email);
    return existing.uid;
  } catch (err: unknown) {
    if ((err as { code?: string }).code !== "auth/user-not-found") throw err;
  }
  const created = await auth.createUser({
    email: account.email,
    password: account.password,
    displayName: account.displayName,
    emailVerified: true,
  });
  return created.uid;
}

/** A minimal onboarded profile (mirrors seed-e2e-user.ts shape) and its
 *  public mirror. */
async function ensureProfile(
  uid: string,
  account: { email: string; displayName: string }
): Promise<void> {
  await db
    .collection("users")
    .doc(uid)
    .set(
      {
        uid,
        displayName: account.displayName,
        photoURL: null,
        athleteType: "Lifter",
        weightKg: 70,
        heightCm: 170,
        weeklyWorkoutsTarget: 4,
        weeklyMealsTarget: 10,
        preferredWeightUnit: "kg",
        preferredHeightUnit: "cm",
        darkMode: false,
        onboardingComplete: true,
        // Agreed to the storing of health details (Priv1 call 1), so the
        // account opens on the app rather than on the agreement.
        healthDataConsent: seededHealthConsent(),
        subscriptionTier: "free",
        program: { goal: "recomp", currentPhase: "base" },
        targetCalories: 2200,
        targetProtein: 160,
      },
      { merge: true }
    );
  await db.collection("users").doc(uid).collection("public").doc("profile").set(
    {
      uid,
      displayName: account.displayName,
      displayNameLower: account.displayName.toLowerCase(),
      photoURL: null,
      athleteType: "Lifter",
      currentStreak: 0,
      longestStreak: 0,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

/** A Circle of one made nine days ago, whose code stopped working two
 *  days ago: its card offers the invite, and both sheets offer only a new
 *  code. */
async function seedExpiredCode(now: number): Promise<void> {
  const uid = await ensureUser(CIRCLES_EXPIRED_CODE_USER);
  await ensureProfile(uid, CIRCLES_EXPIRED_CODE_USER);
  const made = now - 9 * 86_400_000;
  await db.doc(`goalSpaces/${EXPIRED_SPACE_ID}`).set({
    id: EXPIRED_SPACE_ID,
    type: "strength_block",
    title: "Lunchtime Lifters",
    visibility: "invite_only",
    ownerId: uid,
    memberCount: 1,
    maxMembers: 8,
    targetDate: null,
    active: true,
    inviteCode: "Q3M8T6WZ",
    inviteCodeExpiresAt: now - 2 * 86_400_000,
    createdAt: made,
  });
  await db.doc(`goalSpaces/${EXPIRED_SPACE_ID}/members/${uid}`).set({
    uid,
    displayName: CIRCLES_EXPIRED_CODE_USER.displayName,
    photoURL: null,
    role: "owner",
    joinedAt: made,
  });
  await db.doc(`users/${uid}/journeys/${EXPIRED_SPACE_ID}`).set({
    id: EXPIRED_SPACE_ID,
    type: "strength_block",
    title: "Lunchtime Lifters",
    goalSpaceId: EXPIRED_SPACE_ID,
    targetDate: null,
    createdAt: made,
  });
  await db.doc(`goalSpaces/${EXPIRED_SPACE_ID}/events/capture-join-1`).set({
    uid,
    kind: "joined",
    text: null,
    weekKey: null,
    createdAt: made,
  });
}

async function main() {
  const uid = await ensureUser(CIRCLES_CAPTURE_USER);
  const now = Date.now();
  const weekKey = localWeekKey();
  await ensureProfile(uid, CIRCLES_CAPTURE_USER);

  // The Circle — server-shaped docs (goalSpaceMembership.js contract).
  await db.doc(`goalSpaces/${SPACE_ID}`).set({
    id: SPACE_ID,
    type: "strength_block",
    title: "Autumn Strength Crew",
    visibility: "invite_only",
    ownerId: uid,
    memberCount: 4,
    maxMembers: 8,
    targetDate: null,
    active: true,
    inviteCode: "K7P49M2H",
    // Made with the Circle, so it works for one more day of its seven.
    inviteCodeExpiresAt: now + 86_400_000,
    createdAt: now - 6 * 86_400_000,
  });
  /* The week as far as it has come: a session on each listed day (Monday 0)
     that is not still ahead, and always one today for those who train. */
  const days = weekDays(weekKey);
  const todayIndex = days.indexOf(localDateString());
  const on = (...listed: number[]) =>
    days.map((_, i) => (i <= todayIndex && listed.includes(i) ? 1 : 0));
  const weekOf = (lifts: number[], runs: number[], planned: number) => ({
    week: { weekKey, lifts, runs, planned },
  });
  const members = [
    {
      uid,
      displayName: CIRCLES_CAPTURE_USER.displayName,
      role: "owner",
      ...weekOf(on(0, 2, 4), on(), 4),
    },
    {
      uid: PARTNER_UID,
      displayName: "Maya Chen",
      role: "member",
      ...weekOf(on(0, 3), on(1, todayIndex), 4),
    },
    {
      uid: ASKING_UID,
      displayName: "Sam Ortiz",
      role: "member",
      ...weekOf(on(), on(0), 3),
      status: { weekKey, value: "push", at: now - 3 * 3_600_000 },
    },
    {
      uid: PRIVATE_UID,
      displayName: "Priya Nair",
      role: "member",
      sharesWeek: false,
    },
  ];
  for (const [i, member] of members.entries())
    await db.doc(`goalSpaces/${SPACE_ID}/members/${member.uid}`).set({
      photoURL: null,
      joinedAt: now - (6 - i) * 86_400_000,
      ...member,
    });
  for (const i of [0, 2, 4].filter((day) => day <= todayIndex))
    await db.doc(`users/${uid}/workouts/capture-circle-${i}`).set({
      date: days[i],
      name: "Upper body",
      exercises: [
        {
          name: "Bench Press",
          sets: [{ reps: 8, weightKg: 60, completed: true }],
        },
      ],
      totalVolume: 480,
      duration: 2700,
      createdAt: now - (todayIndex - i) * 86_400_000,
    });
  await db.doc(`users/${uid}/journeys/${SPACE_ID}`).set({
    id: SPACE_ID,
    type: "strength_block",
    title: "Autumn Strength Crew",
    goalSpaceId: SPACE_ID,
    targetDate: null,
    createdAt: now - 6 * 86_400_000,
  });

  // Recent: who joined, and Maya's shared session.
  await db.doc(`goalSpaces/${SPACE_ID}/events/capture-join-1`).set({
    uid,
    kind: "joined",
    text: null,
    weekKey: null,
    createdAt: now - 6 * 86_400_000,
  });
  await db.doc(`goalSpaces/${SPACE_ID}/events/capture-join-2`).set({
    uid: PARTNER_UID,
    kind: "joined",
    text: null,
    weekKey: null,
    createdAt: now - 5 * 86_400_000,
  });
  await db.doc(`goalSpaces/${SPACE_ID}/events/capture-session-1`).set({
    uid: PARTNER_UID,
    kind: "session_completed",
    text: "First 5 km under 30",
    weekKey: null,
    createdAt: now - 26 * 3_600_000,
  });

  await seedExpiredCode(now);

  console.log(
    `[seed-circles-capture] Done — ${CIRCLES_CAPTURE_USER.email} owns ${SPACE_ID} (week ${weekKey}); ` +
      `${CIRCLES_EXPIRED_CODE_USER.email} owns ${EXPIRED_SPACE_ID}, its code expired.`
  );
}

main().catch((err) => {
  console.error("[seed-circles-capture] Failed:", err);
  process.exit(1);
});
