import { newAccountAtSetup, openSignInForm } from "./helpers/auth";
/**
 * PR #820 — offline-queue uid isolation, end-to-end on the real app
 * (the two-account "device test" row in the pre-launch QA backlog).
 *
 * The journey the backlog row describes, driven for real: sign in as A,
 * go offline, log activity (a queued write lands in
 * `localStorage['tropos_offline_queue']` tagged `uid: <A>`), sign out
 * while offline via the app's own Sign Out, sign in as B on the same
 * device/context, prove A's queued write neither appears under B nor
 * leaves the queue, then return as A and watch the queue flush under
 * A's auth — the flushed doc carries `_offlineCreatedAt`, which only
 * `flushQueue` writes, so its presence proves the doc came from the
 * queue rather than any live write path.
 *
 * Vehicle note — the row says "log a workout", but no workout surface
 * routes through the offline queue today: programme completion
 * (`completeWorkoutDay`) commits a `writeBatch` directly (offline it
 * rides the Firestore SDK's own pending-mutation queue + the persisted
 * session draft), and `useWorkouts.saveWorkout` is a pinned orphan
 * export (see symbolReachability). The Food page queues both the meal and its daily-log write
 * (`DailyLogsProvider.saveLog` → `safeMerge`), triggered by logging a
 * meal. The contract under test — enqueue tagged with uid, survive
 * sign-out and an account switch, never flush under another uid, flush
 * under the owner on return — is identical regardless of which
 * collection the queued write targets.
 *
 * How "offline" is driven — navigator.onLine override, NOT
 * `context.setOffline`. The app's queue gate is `navigator.onLine` on
 * both sides: `safeMerge`/`safeSave` check it before attempting the
 * live write, and AppRoutes' `tryFlush` early-returns on it. Overriding
 * the getter (plus dispatching the offline event) therefore drives the
 * exact branches the queue contract lives on. `context.setOffline` was
 * tried first and hit a rig-level fault: after the offline→online
 * cycle, the Firestore SDK re-establishes its Listen channel but its
 * WebChannel WRITE stream never comes back (observed via network
 * capture: Listen POSTs resume with 200s, no Write channel request is
 * ever issued again), so every later server ack hangs — B's saves sat
 * pending behind latency-compensated UI for >25s across two runs and a
 * page reload (the cache is `persistentLocalCache`, so a reload doesn't
 * clear SDK state either). The override keeps offline fidelity anyway:
 * the Firestore SDK's own connectivity monitor listens for the same
 * browser offline event, so it parks live writes locally exactly as
 * under real airplane mode (A's meal write pends and only drains when A
 * next signs in online) — but because the emulator was never actually
 * unreachable, the SDK's write stream comes back cleanly afterwards.
 * Queue assertions cover both `users/{uid}/logs` and `users/{uid}/meals`. What this
 * deliberately does not exercise is Chromium's disconnected network
 * stack — that stays a real-device (airplane-mode) concern.
 *
 * The SHARE queue (`tropos.share.queue`, PR #820's second row) rides
 * the same journey, and since the #1887 fix (this PR) the ENQUEUE half
 * is driven for real: still offline, A saves a synthetic finished run
 * through the actual RunSummary journey (the page hydrates from router
 * navigation state — no GPS involved), answers the finish screen's
 * one-time share question with followers, and the pre-gated offline branch
 * queues the post, with the finish screen's "Will share with your
 * followers when you're back online" asserted. Before #1887, every enqueueShare site
 * sat behind an awaited Firestore write that PARKS offline (the SDK
 * durably queues the mutation and acks only on reconnect; it never
 * rejects for connectivity), so the share queue was drain-only
 * machinery — the fix pre-gates those saves on navigator.onLine and
 * proceeds on the durable local commit. B's pending share is seeded
 * (the exact PendingShare shape) as the drain-completion anchor: B's
 * drain (ShareComposerSheet's [isOnline, uid] effect → drainQueue →
 * postActivity) must post B's share and leave A's REAL entry queued
 * with no A-authored activity doc existing; A's return drains A's
 * share under A's auth and empties the queue.
 *
 * Fixture: two brand-new accounts minted through the real signup form,
 * `onboardingComplete` patched via the emulator's rules-free REST
 * surface (as new-user-feed.screens.capture.spec.ts does) — no
 * dependency on the shared seed user, whose logs other parallel specs
 * write to.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { emulatorActive } from "./helpers/emulator";
import { restHealthConsent } from "./helpers/healthConsent";

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const PASSWORD = "test-password-123";
const QUEUE_KEY = "tropos_offline_queue";
const SHARE_QUEUE_KEY = "tropos.share.queue";

interface QueueEntry {
  uid: string;
  collectionPath: string;
  docId?: string;
}

interface RestDoc {
  name: string;
  fields?: Record<string, Record<string, unknown>>;
}

test.use({
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

/** Look up a user's uid in the emulator by email (Bearer owner bypasses
 *  auth in the emulator). */
async function uidByEmail(email: string): Promise<string> {
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/projects/demo-tropos/accounts:query`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer owner",
      },
      body: "{}",
    }
  );
  if (!res.ok) {
    throw new Error(`auth emulator query failed: ${await res.text()}`);
  }
  const { userInfo } = (await res.json()) as {
    userInfo?: { localId: string; email?: string }[];
  };
  const localId = userInfo?.find((u) => u.email === email)?.localId;
  if (!localId) throw new Error(`user ${email} not found in auth emulator`);
  return localId;
}

/** Wait until the signup's own profile write has landed server-side.
 *  `writeNewProfileDocs` commits the FULL default profile from the
 *  browser as a non-merge batch (including `onboardingComplete: false`)
 *  concurrently with the onboarding screen rendering — patching before
 *  it lands loses the race, because the batch then clobbers the patch
 *  and the account stays stuck in onboarding (observed live). Poll for
 *  `athleteType`, a field only that batch writes. */
async function awaitSignupProfileDoc(uid: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const res = await fetch(
      `http://${FS_HOST}/v1/projects/demo-tropos/databases/(default)/documents/users/${uid}`,
      { headers: { Authorization: "Bearer owner" } }
    );
    if (res.ok) {
      const body = (await res.json()) as RestDoc;
      if (body.fields?.athleteType) return;
    }
    if (Date.now() > deadline) {
      throw new Error(`signup profile doc for ${uid} never landed`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Mark the account onboarding-complete via the Firestore emulator's
 *  rules-free REST surface, so the app routes to the full shell. */
async function completeOnboardingDirect(
  uid: string,
  displayName: string
): Promise<void> {
  const res = await fetch(
    `http://${FS_HOST}/v1/projects/demo-tropos/databases/(default)/documents/users/${uid}?updateMask.fieldPaths=onboardingComplete&updateMask.fieldPaths=displayName&updateMask.fieldPaths=healthDataConsent`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer owner",
      },
      body: JSON.stringify({
        fields: {
          onboardingComplete: { booleanValue: true },
          displayName: { stringValue: displayName },
          // Agreed to the storing of health details (Priv1 call 1).
          healthDataConsent: restHealthConsent(),
        },
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`firestore emulator patch failed: ${await res.text()}`);
  }
}

/** List a user's `logs` subcollection straight from the emulator,
 *  bypassing rules — the server-side ground truth the queue assertions
 *  need (what actually landed, under whom). */
async function listLogDocs(
  uid: string,
  collection = "logs"
): Promise<RestDoc[]> {
  const res = await fetch(
    `http://${FS_HOST}/v1/projects/demo-tropos/databases/(default)/documents/users/${uid}/${collection}`,
    { headers: { Authorization: "Bearer owner" } }
  );
  if (!res.ok) {
    throw new Error(`firestore emulator list failed: ${await res.text()}`);
  }
  const body = (await res.json()) as { documents?: RestDoc[] };
  return body.documents ?? [];
}

function readQueue(page: Page): Promise<QueueEntry[]> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "[]") as never[],
    QUEUE_KEY
  );
}

function readShareQueue(page: Page): Promise<QueueEntry[]> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "[]") as never[],
    SHARE_QUEUE_KEY
  );
}

/** Count `activities` docs authored by `uid`, straight from the
 *  emulator. The collection is shared across parallel spec runs, so
 *  always filter by this run's own (fresh) uids. */
async function activitiesByAuthor(uid: string): Promise<number> {
  const res = await fetch(
    `http://${FS_HOST}/v1/projects/demo-tropos/databases/(default)/documents/activities?pageSize=300`,
    { headers: { Authorization: "Bearer owner" } }
  );
  if (!res.ok) {
    throw new Error(`firestore emulator list failed: ${await res.text()}`);
  }
  const body = (await res.json()) as { documents?: RestDoc[] };
  return (body.documents ?? []).filter(
    (d) => (d.fields?.authorId as { stringValue?: string })?.stringValue === uid
  ).length;
}

/** Flip the app's own offline gate: navigator.onLine reads false and
 *  the offline event fires. Real network stays up (see header). The
 *  override is page-session-scoped — any full navigation clears it. */
async function goOffline(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    window.dispatchEvent(new Event("offline"));
  });
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
}

/** Mint a fresh onboarded account through the real signup form, then
 *  leave it signed OUT via the app's own Sign Out (never localStorage
 *  wipes — the queue under test must survive every transition). */
async function mintOnboardedAccount(
  page: Page,
  email: string,
  displayName: string
): Promise<string> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await newAccountAtSetup(page, email, PASSWORD);
  // Onboarding step 0 confirms the account + profile doc exist.
  await page
    .getByRole("radio", { name: /strength first/i })
    .waitFor({ state: "visible", timeout: 30_000 });

  const uid = await uidByEmail(email);
  await awaitSignupProfileDoc(uid);
  await completeOnboardingDirect(uid, displayName);

  // Reload into the full shell straight onto the account page, then use
  // the app's real Sign Out so auth clears without touching the queue.
  await page.goto("settings/account");
  await signOutViaUI(page);
  return uid;
}

/** A fresh account's FIRST logged activity earns a badge, and the
 *  BadgeEarnedModal celebration (fixed inset-0 z-50, mounted by the
 *  authed-root streaks provider over whatever page is showing)
 *  swallows pointer events until dismissed — CI caught it intercepting
 *  the Settings-gear tap for 35 straight actionability retries while
 *  local runs happened to win the race. Dismiss it the way a user
 *  does: backdrop taps crack the seal, one more dismisses. Bounded and
 *  best-effort — when no celebration is pending this costs one short
 *  probe. */
async function dismissBadgeCelebration(
  page: Page,
  probeMs: number
): Promise<void> {
  const dialog = page.getByRole("dialog", { name: /badge/i });
  try {
    await dialog.waitFor({ state: "visible", timeout: probeMs });
  } catch {
    return; // no celebration pending
  }
  for (let i = 0; i < 10 && (await dialog.isVisible()); i++) {
    await page.mouse.click(8, 300);
    await page.waitForTimeout(350);
  }
  await expect(dialog).not.toBeVisible();
}

/** Click a control the badge celebration can cover, dismissing it as
 *  many times as it takes.
 *
 *  A single `dismissBadgeCelebration` before the click is a race, and it
 *  is the one CI kept losing. The overlay mounts ASYNCHRONOUSLY after a
 *  navigation — the streaks provider evaluates badges off a Firestore
 *  read — so when it is slower than the probe the helper returns "no
 *  celebration pending", the modal mounts a beat later, and Playwright
 *  spends its entire actionability budget watching
 *  `fixed inset-0 z-50` intercept pointer events. The failure is
 *  identical every time (35+ retries, "element is not stable"), and it
 *  reproduced on two unrelated PRs; the same commit produced one passing
 *  and one failing run, which is what a race looks like from outside.
 *
 *  Retrying the PAIR closes it: a click that loses the race fails in
 *  seconds rather than twenty, and the next pass finds a modal that has
 *  now mounted and dismisses it for real. */
async function clickPastCelebration(
  page: Page,
  target: Locator,
  probeMs = 1_000
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // First pass keeps the cheap probe for the common no-celebration
    // case; later passes wait long enough to catch a late mount.
    await dismissBadgeCelebration(page, attempt === 0 ? probeMs : 4_000);
    try {
      await target.click({ timeout: 8_000 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** Click the app's Sign Out (rendered on /settings/account) and wait
 *  for the Login screen: the welcome, as every signed-out visit opens
 *  there, a phone that has had an account too (DS9 STATUS). */
async function signOutViaUI(page: Page): Promise<void> {
  const signOut = page.getByRole("button", { name: "Sign out" });
  await signOut.waitFor({ state: "visible", timeout: 20_000 });
  // The badge celebration can mount late over this page too (both
  // accounts log their first activity in this journey).
  await clickPastCelebration(page, signOut);
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Sign out" })
    .click();
  await page
    .getByRole("button", { name: "Build my week", exact: true })
    .waitFor({ state: "visible", timeout: 20_000 });
}

/** Sign in from an already-rendered Login screen, by its Sign in. */
async function signInFromLoginScreen(page: Page, email: string): Promise<void> {
  await openSignInForm(page);
  await page.fill("#login-email", email);
  await page.fill("#login-password", PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  // Bottom nav renders only under the authed Layout.
  await expect(page.locator("nav").first()).toBeVisible({ timeout: 20_000 });
}

/** Log through the real composer. Both online and offline saves confirm
 *  after durable local acceptance; the server assertions below verify flush. */
async function logMealViaComposer(
  page: Page,
  opts: { expectAck: boolean }
): Promise<void> {
  const composer = page.getByLabel("What did you eat");
  await composer.waitFor({ state: "visible", timeout: 20_000 });
  await composer.fill("2 eggs, toast");
  await page.getByRole("button", { name: "Log meal" }).click();
  if (opts.expectAck) {
    await expect(page.getByText(/2 items logged/i)).toBeVisible({
      timeout: 15_000,
    });
  } else {
    await expect(
      page.getByText(/Saved on this phone\. Syncs when/)
    ).toBeVisible({
      timeout: 15_000,
    });
  }
}

/** Deliver a finished run through the same route as the tracker, staying offline. */
async function openFinishedRun(page: Page): Promise<void> {
  await page.evaluate(() => {
    const runData = {
      points: [],
      distance: 5000,
      elapsed: 1800,
      splits: [],
      elevationGain: 0,
    };
    history.pushState(
      { usr: runData, key: "e2e-run", idx: (history.state?.idx ?? 0) + 1 },
      "",
      "/Maiin/run-summary"
    );
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: history.state })
    );
  });
  await page
    .getByRole("button", { name: "Save run" })
    .waitFor({ timeout: 20_000 });
}

async function shareRunOffline(page: Page): Promise<void> {
  await openFinishedRun(page);
  await page
    .getByRole("button", { name: "Save run" })
    .click({ timeout: 20_000 });
  // Pre-#1887 this await parked forever offline; now the save
  // confirms on the durable local commit. Sharing is an explicit action.
  await expect(
    page.getByRole("button", { name: "Done", exact: true })
  ).toBeVisible({
    timeout: 15_000,
  });
  // A's first finish asks once; answering shares this run straight away,
  // which offline means queueing it, and the finish screen says so.
  await page
    .getByRole("button", { name: "Followers", exact: true })
    .click({ timeout: 15_000 });
  await expect(
    page.getByText("Will share with your followers when you’re back online", {
      exact: true,
    })
  ).toBeVisible({ timeout: 10_000 });
}

/** Refuse one queue read while leaving its existing records and all other storage intact. */
async function blockQueueRead(page: Page, queueKey: string) {
  await page.evaluate((key) => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) {
      if (k === key) throw new DOMException("Storage blocked", "SecurityError");
      return original.call(this, k);
    };
    window.addEventListener(
      "restore-queue-read",
      () => {
        Storage.prototype.getItem = original;
      },
      { once: true }
    );
  }, queueKey);
}

async function restoreQueueRead(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("restore-queue-read"));
  });
}

async function reconnect(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => true,
    });
    window.dispatchEvent(new Event("online"));
  });
}

test.describe("offline-queue uid isolation across an account switch", () => {
  test.skip(
    !emulatorActive,
    "needs the Firebase emulator (auth-emulator project)"
  );

  test.beforeEach(async ({ page }) => {
    // Diagnostic breadcrumbs for CI triage: Firestore emulator traffic
    // and app console errors land in the Playwright stdout, so a
    // failure shows whether the SDK's Write channel was ever opened.
    page.on("request", (r) => {
      if (r.url().includes(":8080/google.firestore"))
        console.log(`[fs-req] ${r.method()} ${r.url().slice(0, 140)}`);
    });
    page.on("requestfailed", (r) => {
      console.log(
        `[req-failed] ${r.method()} ${r.url().slice(0, 140)} :: ${r.failure()?.errorText}`
      );
    });
    page.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning")
        console.log(`[console-${m.type()}] ${m.text().slice(0, 200)}`);
    });
    await page.addInitScript(() => {
      // The emulator warning banner overlays the bottom of the viewport
      // and intercepts taps on the bottom nav (bodyweight-spec fix).
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none !important}";
        document.head.appendChild(style);
      });
    });
  });

  test("a short run saved offline keeps its sync status explicit", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const email = `offline-short-${Date.now()}-${Math.floor(Math.random() * 1e6)}@tropos.test`;
    const uid = await mintOnboardedAccount(page, email, "Offline Short Run");
    await page.goto("/");
    await signInFromLoginScreen(page, email);
    await goOffline(page);

    // A short run has its own confirmation. It must acknowledge the
    // local save without claiming that the run is already on the account.
    await page.evaluate(() => {
      history.pushState(
        {
          usr: {
            points: [],
            distance: 0,
            elapsed: 5,
            splits: [],
            elevationGain: 0,
            // Legacy payloads without a mode deliberately skip validation.
            runConfig: { activityType: "freerun" },
          },
          key: "e2e-short-run",
          idx: (history.state?.idx ?? 0) + 1,
        },
        "",
        "/Maiin/run-summary"
      );
      window.dispatchEvent(
        new PopStateEvent("popstate", { state: history.state })
      );
    });
    await expect(page.getByText("Run too short", { exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await clickPastCelebration(
      page,
      page.getByRole("button", { name: "Save anyway" })
    );
    await expect(
      page.getByRole("button", { name: "Done", exact: true })
    ).toBeVisible();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Saved on this phone. Syncs when you’re back online.", {
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByText("We’ve kept this run on your account.", { exact: true })
    ).toHaveCount(0);
    const queued = (await readQueue(page)).filter(
      (entry) => entry.collectionPath === `users/${uid}/runs`
    );
    expect(queued).toHaveLength(1);
    expect(queued[0].uid).toBe(uid);
    expect(queued[0].docId).toBeTruthy();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        get: () => false,
      });
    });
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Done", exact: true })
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Save anyway" })).toHaveCount(
      0
    );
    // Leave the summary: the recovery entry must outlive its React state.
    await clickPastCelebration(
      page,
      page.getByRole("button", { name: "Done", exact: true })
    );
    expect(
      (await readQueue(page))
        .filter((entry) => entry.collectionPath === `users/${uid}/runs`)
        .map((entry) => entry.docId)
    ).toEqual([queued[0].docId]);
  });

  test("an unreadable offline queue preserves a logged meal through a run save and retry", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const email = `offline-retry-${Date.now()}-${Math.floor(Math.random() * 1e6)}@tropos.test`;
    const uid = await mintOnboardedAccount(page, email, "Meal and Run");
    await page.goto("/");
    await signInFromLoginScreen(page, email);
    await page.goto("food");
    await page.getByLabel("What did you eat").waitFor({ timeout: 20_000 });
    await expect
      .poll(() => listLogDocs(uid), { timeout: 20_000 })
      .toHaveLength(1);
    await goOffline(page);
    await logMealViaComposer(page, { expectAck: false });
    const meal = (await readQueue(page)).find(
      (e) => e.collectionPath === `users/${uid}/meals`
    );
    expect(meal?.docId).toBeTruthy();
    await dismissBadgeCelebration(page, 4_000);
    await openFinishedRun(page);
    await blockQueueRead(page, QUEUE_KEY);
    await page.getByRole("button", { name: "Save run" }).click();
    await expect(
      page.getByText("Couldn’t save your run", { exact: true })
    ).toBeVisible();
    await restoreQueueRead(page);
    expect(await readQueue(page)).toContainEqual(meal);
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Done", exact: true })
    ).toBeVisible();
    expect(await readQueue(page)).toContainEqual(meal);
    expect(await listLogDocs(uid, "runs")).toHaveLength(0);
    await reconnect(page);
    await expect
      .poll(() => readQueue(page), { timeout: 20_000 })
      .toHaveLength(0);
    const meals = await listLogDocs(uid, "meals");
    expect(meals).toHaveLength(1);
    expect(meals[0].name.endsWith(`/meals/${meal!.docId}`)).toBe(true);
    expect(await listLogDocs(uid, "runs")).toHaveLength(1);
    expect(await activitiesByAuthor(uid)).toBe(0);
  });

  test("failed offline Undo never confirms or posts on reconnect, and the run still syncs", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const email = `offline-undo-${Date.now()}-${Math.floor(Math.random() * 1e6)}@tropos.test`;
    const uid = await mintOnboardedAccount(page, email, "Offline Undo");
    await page.goto("/");
    await signInFromLoginScreen(page, email);
    await goOffline(page);
    await shareRunOffline(page);
    const queued = await readShareQueue(page);
    expect(queued).toHaveLength(1);
    expect(queued[0].uid).toBe(uid);

    await blockQueueRead(page, SHARE_QUEUE_KEY);
    const undo = page.getByRole("button", { name: "Undo sharing" });
    const cancelled = page.getByText("It won’t be shared.", { exact: true });
    await clickPastCelebration(page, undo);
    await expect(
      page.getByText("Couldn’t undo sharing. Try again before leaving.")
    ).toBeVisible();
    await expect(cancelled).toHaveCount(0);
    await expect(undo).toBeEnabled();
    await restoreQueueRead(page);
    await reconnect(page);
    // Observe the independent session write reach Firestore before the retry.
    await expect
      .poll(() => listLogDocs(uid, "runs"), { timeout: 20_000 })
      .toHaveLength(1);
    expect(await readShareQueue(page)).toEqual(queued);
    expect(await activitiesByAuthor(uid)).toBe(0);
    await clickPastCelebration(page, undo);
    await expect(cancelled).toBeVisible();
    await expect(
      page.getByText("Couldn’t undo sharing. Try again before leaving.")
    ).toHaveCount(0);
    expect(await readShareQueue(page)).toHaveLength(0);
    expect(await activitiesByAuthor(uid)).toBe(0);
    expect(await listLogDocs(uid, "runs")).toHaveLength(1);
  });

  test("A's offline write survives B's session untouched and flushes only under A", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const emailA = `offline-a-${stamp}@tropos.test`;
    const emailB = `offline-b-${stamp}@tropos.test`;

    const uidA = await mintOnboardedAccount(page, emailA, "Offline User A");
    const uidB = await mintOnboardedAccount(page, emailB, "Offline User B");

    // ── Phase 1: A goes "offline" mid-session and logs activity.
    await page.goto("/");
    await signInFromLoginScreen(page, emailA);
    await page.goto("food");
    await page
      .getByLabel("What did you eat")
      .waitFor({ state: "visible", timeout: 20_000 });
    // Food records a confirmed empty day while A is still online. Wait for
    // that legitimate write before taking the offline baseline: composer
    // visibility alone can precede the server acknowledgement.
    const selectedDate = await page.locator('input[type="date"]').inputValue();
    await expect
      .poll(
        async () =>
          (await listLogDocs(uidA)).some(
            (doc) =>
              doc.name.endsWith(`/logs/${selectedDate}`) &&
              doc.fields?.meals?.integerValue === "0"
          ),
        { timeout: 15_000 }
      )
      .toBe(true);
    const logsBeforeOffline = await listLogDocs(uidA);
    expect(logsBeforeOffline).toHaveLength(1);
    expect(logsBeforeOffline[0].fields?._offlineCreatedAt).toBeUndefined();
    await goOffline(page);

    await logMealViaComposer(page, { expectAck: false });

    // Both the meal and its activity summary queue under A before any network write.
    await expect
      .poll(async () => await readQueue(page), { timeout: 10_000 })
      .toHaveLength(2);
    const initialQueue = await readQueue(page);
    const queued = initialQueue.find(
      (entry) => entry.collectionPath === `users/${uidA}/logs`
    )!;
    const queuedMeal = initialQueue.find(
      (entry) => entry.collectionPath === `users/${uidA}/meals`
    )!;
    expect(queuedMeal.uid).toBe(uidA);
    expect(queuedMeal.docId).toBeTruthy();
    expect(queued.uid).toBe(uidA);
    expect(queued.collectionPath).toBe(`users/${uidA}/logs`);
    const queuedDocId = queued.docId;
    expect(queuedDocId).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(queuedDocId).toBe(selectedDate);
    // The offline activity changes nothing in A's existing server log, and
    // neither its meal nor its run has reached the server.
    expect(await listLogDocs(uidA)).toEqual(logsBeforeOffline);
    expect(await listLogDocs(uidA, "meals")).toHaveLength(0);
    expect(await listLogDocs(uidA, "runs")).toHaveLength(0);
    // The line at the top counts the meal, and not its activity summary.
    await expect(
      page.getByRole("button", { name: /^Offline\s*· 1 saved on this phone$/ })
    ).toBeVisible({ timeout: 10_000 });

    // A's first activity just landed — give its badge celebration time
    // to mount and clear it before the click-through navigation below.
    await dismissBadgeCelebration(page, 4_000);

    // ── Phase 1b (#1887): the REAL share enqueue, via the run-save
    // journey. RunSummary hydrates from router navigation state, so
    // push a synthetic finished run client-side (5km / 30min — well
    // above the invalid-run thresholds; no GPS points needed) — the
    // page session, and with it the navigator override, survives.
    await shareRunOffline(page);
    const queuedRuns = (await readQueue(page)).filter(
      (entry) => entry.collectionPath === `users/${uidA}/runs`
    );
    expect(queuedRuns).toHaveLength(1);
    const queuedRun = queuedRuns[0];
    const sharesAfterEnqueue = await readShareQueue(page);
    expect(sharesAfterEnqueue).toHaveLength(1);
    expect(sharesAfterEnqueue[0].uid).toBe(uidA);
    // Nothing posted anywhere — the share is parked, not published.
    expect(await activitiesByAuthor(uidA)).toBe(0);

    // Back to Food (client-side), clearing the post-session prompts a
    // first run can raise: a fresh badge celebration and the streak
    // reminder priming modal ("No thanks" is its once-ever decline).
    await page.goBack();
    await dismissBadgeCelebration(page, 2_000);
    try {
      await page
        .getByRole("button", { name: "No thanks" })
        .click({ timeout: 2_000 });
    } catch {
      /* priming modal didn't fire — coordinator gating varies */
    }

    // ── Phase 2: still "offline", sign out via the app's own UI.
    // Client-side navigation (Food → Home → gear → Account) keeps the
    // page session, and with it the navigator override, alive until the
    // sign-out lands — so no flush can fire under A on the way out.
    await page.getByRole("link", { name: /^Home/ }).click();
    await clickPastCelebration(page, page.getByLabel("Settings"));
    // The Settings list's Account row, by its name (its plan follows).
    // Pinned against the real list by settingsAccountRowSelector.test.tsx.
    await clickPastCelebration(
      page,
      page.getByRole("link", { name: /^account/i })
    );
    await signOutViaUI(page);

    // Sign-out must clear neither queue. The write queue may hold MORE
    // than one entry by now — remounting /food offline (the goBack from
    // the run summary) re-fires the daily-log effect, which queues the
    // same date-keyed merge write again. Real behavior, and convergent:
    // duplicates target one docId and merge idempotently on flush. What
    // matters here is that every entry belongs to A and retains its original target.
    const queueAtSignOut = await readQueue(page);
    expect(queueAtSignOut.length).toBeGreaterThanOrEqual(2);
    for (const entry of queueAtSignOut) {
      expect(entry.uid).toBe(uidA);
      expect([
        `users/${uidA}/logs`,
        `users/${uidA}/meals`,
        `users/${uidA}/runs`,
      ]).toContain(entry.collectionPath);
      expect(entry.docId).toBe(
        entry.collectionPath.endsWith("/meals")
          ? queuedMeal.docId
          : entry.collectionPath.endsWith("/runs")
            ? queuedRun.docId
            : queuedDocId
      );
    }
    expect(await readShareQueue(page)).toHaveLength(1);

    // ── Phase 3: B signs in on the same device (fresh page session, so
    // navigator.onLine is genuinely true again). B's sign-in runs the
    // AppRoutes mount flush with A's entry present. "A's entry is still
    // queued" is a NEGATIVE claim, and a negative under a timer proves
    // nothing (the CLAUDE.md waitFor rule) — so anchor it: seed a
    // second queued entry tagged with B's uid, exactly the shape the
    // app itself queues, before B signs in. The same flush pass must
    // consume B's entry and skip A's — when B's doc lands server-side,
    // the scan provably ran to completion over both entries.
    const anchorDate = new Date(Date.now() - 86_400_000).toLocaleDateString(
      "en-CA"
    );
    await page.evaluate(
      ([key, uid, date]) => {
        const queue = JSON.parse(
          localStorage.getItem(key) ?? "[]"
        ) as unknown[];
        queue.push({
          id: crypto.randomUUID(),
          uid,
          collectionPath: `users/${uid}/logs`,
          docId: date,
          merge: true,
          data: { date, workouts: 0, meals: 1, hasPR: false, notes: "" },
          timestamp: Date.now(),
        });
        localStorage.setItem(key, JSON.stringify(queue));
      },
      [QUEUE_KEY, uidB, anchorDate] as const
    );

    // SHARE queue: A's entry is REAL (enqueued by the run-save journey
    // in phase 1b). Append a seeded entry for B — the exact
    // PendingShare shape enqueueShare writes — as the drain-completion
    // anchor: the same drain pass that posts B's must keep A's.
    await page.evaluate(
      ([key, b]) => {
        const queue = JSON.parse(
          localStorage.getItem(key) ?? "[]"
        ) as unknown[];
        queue.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          uid: b,
          payload: {
            authorId: b,
            authorName: "Offline User B",
            type: "workout",
            visibility: "followers",
            workoutName: "Queued Session",
            activityTitle: "Queued Session",
            exerciseCount: 1,
            totalVolume: 100,
            duration: 600,
            muscleGroups: [],
          },
          queuedAt: Date.now(),
        });
        localStorage.setItem(key, JSON.stringify(queue));
      },
      [SHARE_QUEUE_KEY, uidB] as const
    );

    await page.goto("/");
    await signInFromLoginScreen(page, emailB);

    // B's mount flush consumed B's entry — with flush provenance…
    await expect
      .poll(
        async () =>
          (await listLogDocs(uidB)).some(
            (d) =>
              d.name.endsWith(`/logs/${anchorDate}`) &&
              d.fields?._offlineCreatedAt !== undefined
          ),
        { timeout: 20_000 }
      )
      .toBe(true);
    // …so the queue settling back to exactly A's entries is the SAME
    // pass keeping them, not a timer hoping nothing happened.
    await expect
      .poll(async () => await readQueue(page), { timeout: 10_000 })
      .toHaveLength(queueAtSignOut.length);
    for (const kept of await readQueue(page)) {
      expect(kept.uid).toBe(uidA);
    }
    expect(await listLogDocs(uidA)).toEqual(logsBeforeOffline);
    expect(await listLogDocs(uidA, "meals")).toHaveLength(0);
    expect(await listLogDocs(uidA, "runs")).toHaveLength(0);

    // Share drain, same doctrine: B's pending share posts (the drain
    // pass provably completed)…
    await expect
      .poll(async () => await activitiesByAuthor(uidB), { timeout: 20_000 })
      .toBe(1);
    // …while that same pass kept A's share queued, and no A-authored
    // activity exists anywhere.
    await expect
      .poll(async () => await readShareQueue(page), { timeout: 10_000 })
      .toHaveLength(1);
    const [keptShare] = await readShareQueue(page);
    expect(keptShare.uid).toBe(uidA);
    expect(await activitiesByAuthor(uidA)).toBe(0);

    // B's live writes flow normally too (the online branch, no queue):
    // log a meal, see it ack and land beside the flushed anchor doc.
    await page.goto("food");
    await logMealViaComposer(page, { expectAck: true });
    const selectedDateB = await page.locator('input[type="date"]').inputValue();
    await expect
      .poll(
        async () =>
          (await listLogDocs(uidB)).some(
            (doc) =>
              doc.name.endsWith(`/logs/${selectedDateB}`) &&
              doc.fields?.meals?.integerValue === "1"
          ),
        { timeout: 15_000 }
      )
      .toBe(true);
    expect(await listLogDocs(uidB)).toHaveLength(2);

    // ── Phase 4: B signs out, A returns; the queue flushes under A.
    await page.goto("settings/account");
    await signOutViaUI(page);
    await signInFromLoginScreen(page, emailA);

    await expect
      .poll(
        async () =>
          (await listLogDocs(uidA)).some(
            (doc) =>
              doc.name.endsWith(`/logs/${queuedDocId}`) &&
              doc.fields?.meals?.integerValue === "1" &&
              doc.fields?._offlineCreatedAt !== undefined
          ),
        { timeout: 20_000 }
      )
      .toBe(true);
    const flushedLogs = await listLogDocs(uidA);
    expect(flushedLogs).toHaveLength(1);
    const [flushed] = flushedLogs;
    // The date record the queue targeted is the one it updated…
    expect(flushed.name.endsWith(`/logs/${queuedDocId}`)).toBe(true);
    // …with A's offline activity…
    expect(flushed.fields?.meals?.integerValue).toBe("1");
    // …and flush provenance: only flushQueue writes _offlineCreatedAt,
    // so this doc came from the queue, not a live write path.
    expect(flushed.fields?._offlineCreatedAt).toBeDefined();

    // The original stable meal ID arrives once, under its owner only.
    await expect
      .poll(async () => await listLogDocs(uidA, "meals"), { timeout: 20_000 })
      .toHaveLength(1);
    const [flushedMeal] = await listLogDocs(uidA, "meals");
    expect(flushedMeal.name.endsWith(`/meals/${queuedMeal.docId}`)).toBe(true);
    expect(flushedMeal.fields?.createdAt?.timestampValue).toBeDefined();
    expect(
      (await listLogDocs(uidB, "meals")).some((meal) =>
        meal.name.endsWith(`/meals/${queuedMeal.docId}`)
      )
    ).toBe(false);

    await expect
      .poll(async () => await listLogDocs(uidA, "runs"), { timeout: 20_000 })
      .toHaveLength(1);
    const [flushedRun] = await listLogDocs(uidA, "runs");
    expect(flushedRun.name.endsWith(`/runs/${queuedRun.docId}`)).toBe(true);
    expect(flushedRun.fields?.completedAt?.timestampValue).toBeDefined();
    expect(await listLogDocs(uidB, "runs")).toHaveLength(0);

    // The flush consumed A's entries.
    await expect
      .poll(async () => await readQueue(page), { timeout: 10_000 })
      .toHaveLength(0);

    // A's return also drains A's pending share — the post lands under
    // A's auth and the share queue empties.
    await expect
      .poll(async () => await activitiesByAuthor(uidA), { timeout: 20_000 })
      .toBe(1);
    await expect
      .poll(async () => await readShareQueue(page), { timeout: 10_000 })
      .toHaveLength(0);
  });
});
