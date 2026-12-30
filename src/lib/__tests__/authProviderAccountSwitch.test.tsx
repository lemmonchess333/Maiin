// @vitest-environment jsdom
/**
 * AuthProvider — account-switch isolation.
 *
 * onAuthStateChanged is not awaited by Firebase, so callbacks for account A
 * and B can overlap. These tests force out-of-order resolution and prove that
 * no stale A callback can commit A's identity-derived state under B, that an
 * A→B switch clears A's profile before B hydrates, and that a same-uid token
 * refresh doesn't flicker the profile away.
 *
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake). The
 * old version hand-rolled `getDoc` as a deferred-promise queue and fabricated
 * each account's snapshot inline. Two things improve by moving to the shared
 * fake, beyond removing a second Firestore implementation:
 *
 *   - A and B are now REAL documents at `users/A` and `users/B`, seeded and
 *     read by path. The old snapshots were synthetic and identical in shape,
 *     so nothing connected "the read that resolved" to "the account it was
 *     for" — the test trusted its own array indices.
 *   - `pendingReads()` names the held reads by path, so the interleaving is
 *     asserted rather than assumed. `releaseRead(1)` used to mean "whatever
 *     landed second"; now the test first proves the queue is
 *     `["users/A", "users/B"]`.
 *
 * The late-FAILURE case needed a new fake capability (`rejectRead`), because
 * `failNextFirestore` fires at issue time and so can never produce a read
 * that is still in flight across the switch and only then fails. See the
 * note on `rejectRead` in firestoreFake.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { render, screen, act, cleanup, waitFor } from "@testing-library/react";

// Hoisted shared state (vi.mock factories are hoisted above module init).
const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as { uid: string } | null },
  authCb: null as ((u: { uid: string } | null) => void) | null,
  signUp: null as null | ((email: string, password: string) => Promise<void>),
  sendInitial: vi.fn(async (_uid: string) => {}),
  signOutAction: null as null | (() => Promise<void>),
  transition: vi.fn(async (operation: () => Promise<unknown>) => operation()),
  cancelAllNotifications: vi.fn(async (_options?: { keep?: string }) => {}),
  reload: vi.fn(),
  settled: vi.fn(async (wait: () => Promise<void>) => {
    await wait();
    return true;
  }),
  native: false,
  released: false,
  deviceTz: "UTC" as string | null,
  realTzCheck: false,
  watchSync: vi.fn(async (_uid: string | null) => {}),
  watchClear: vi.fn(async () => {}),
  clearHeartRateSessionsForUser: vi.fn(),
  clearWatchRunSyncStatus: vi.fn(),
  stopHealthExportReconciler: vi.fn(),
  startHealthExportReconciler: vi.fn(() => H.stopHealthExportReconciler),
  stopWatchRunSyncReconciler: vi.fn(),
  startWatchRunSyncReconciler: vi.fn(() => H.stopWatchRunSyncReconciler),
}));
const mockAuth = H.mockAuth;

vi.mock("../platform", () => ({ isNativePlatform: () => H.native }));
vi.mock("../connectedTrainingRelease", () => ({
  get CONNECTED_TRAINING_RELEASED() {
    return H.released;
  },
}));
vi.mock("../watchRunBridge", () => ({
  syncWatchRunAccount: H.watchSync,
  clearWatchRunAccountState: H.watchClear,
}));
vi.mock("../healthWorkoutExport", () => ({
  startHealthExportReconciler: H.startHealthExportReconciler,
}));
vi.mock("../watchRunSyncStatus", () => ({
  startWatchRunSyncReconciler: H.startWatchRunSyncReconciler,
  clearWatchRunSyncStatus: H.clearWatchRunSyncStatus,
}));
vi.mock("../heartRateSession", () => ({
  clearHeartRateSessionsForUser: H.clearHeartRateSessionsForUser,
}));

vi.mock("../firebase", () => ({
  auth: H.mockAuth,
  db: {},
  app: {},
  storage: {},
  functions: {},
  firebaseConfig: {},
}));
/* auth.tsx takes `auth` from firebaseApp (the Firestore-free half of the
   split), so the mock has to cover both halves — the real module calls
   getAuth() at import, which this suite's `firebase/auth` mock does not
   provide. Same shape as above so the suite's intent is unchanged. */
vi.mock("../firebaseApp", () => ({
  auth: H.mockAuth,
  app: {},
  firebaseConfig: {},
}));
vi.mock("@/lib/pushTokenLifecycle", () => ({
  withPushTokenLifecycleTransition: (operation: () => Promise<unknown>) =>
    H.transition(operation),
  invalidatePushTokenLifecycle: vi.fn(),
  waitForPendingPushRegistration: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/pushNotifications", () => ({
  withPushTokenLifecycleTransition: (operation: () => Promise<unknown>) =>
    H.transition(operation),
  invalidatePushTokenLifecycle: vi.fn(),
  stopListeningForForegroundPush: vi.fn(),
  unregisterDeviceToken: vi.fn().mockResolvedValue(undefined),
  waitForPendingPushRegistration: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications", () => ({
  cancelAllNotifications: H.cancelAllNotifications,
}));
// jsdom cannot reload, and the reload is what these tests watch for.
vi.mock("../firestoreCacheClear", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../firestoreCacheClear")>()),
  reloadToClearFirestoreCache: H.reload,
  writesSettled: (wait: () => Promise<void>) => H.settled(wait),
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (
    _a: unknown,
    cb: (u: { uid: string } | null) => void
  ) => {
    H.authCb = cb;
    return () => {
      H.authCb = null;
    };
  },
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
  signInWithCredential: vi.fn(),
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  signOut: vi.fn(),
}));

// The one fake (ADR-0009). `getDocFromCache` models a cold cache and rejects
// synchronously without going through the deferral queue, so the cache-first
// paint in AuthProvider never appears in `pendingReads()` — the held reads
// below are the authoritative server reads only.
vi.mock("firebase/firestore");

vi.mock("../errorReporting", () => ({ setErrorReportingUid: vi.fn() }));
vi.mock("@/lib/firestoreWrite", () => ({
  setDocGuarded: vi.fn().mockResolvedValue(undefined),
  updateDocGuarded: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/accountSecurity", () => ({
  sendVerificationEmail: vi.fn(),
  sendInitialVerificationEmail: H.sendInitial,
}));
vi.mock("@/lib/captureTimezone", () => ({
  getDeviceTimezone: () => H.deviceTz,
  shouldUpdateTimezone: (stored: string | null, device: string | null) =>
    H.realTzCheck && device !== null && device !== stored,
}));

import { AuthProvider, useAuth } from "../auth";
import { noteEmailChange, pendingEmailChange } from "../emailChangeNote";
import { holdRunHistory, placingHistory } from "../runPlacingHistory";
import {
  seedFirestore,
  resetFirestore,
  deferReads,
  pendingReads,
  releaseRead,
  rejectRead,
  resumeReads,
  seedCache,
  failNextFirestore,
  unfiredFailures,
  readDoc,
} from "@/test/firestoreHarness";

function Probe() {
  const auth = useAuth();
  // Hand the sign-up action to the test that drives it.
  useEffect(() => {
    H.signUp = auth.signUp;
    H.signOutAction = auth.signOut;
  }, [auth.signUp, auth.signOut]);
  const { user, profile, loading } = auth;
  return (
    <div
      data-testid="s"
      data-u={user?.uid ?? "null"}
      data-p={profile?.uid ?? "null"}
      data-loading={String(loading)}
      data-load={auth.profileLoad}
      data-watch-failed={String(!!auth.watchAccountCleanup)}
    >
      <button onClick={() => auth.watchAccountCleanup?.retry()}>retry</button>
      <button onClick={() => void auth.refreshProfile().catch(() => {})}>
        read profile again
      </button>
    </div>
  );
}
const state = () => {
  const el = screen.getByTestId("s");
  return {
    u: el.getAttribute("data-u"),
    p: el.getAttribute("data-p"),
    loading: el.getAttribute("data-loading"),
    load: el.getAttribute("data-load"),
    watchFailed: el.getAttribute("data-watch-failed"),
  };
};

// Emit an auth event: set Firebase's current user, then fire the callback.
async function emit(uid: string | null) {
  mockAuth.currentUser = uid ? { uid } : null;
  await act(async () => {
    H.authCb?.(mockAuth.currentUser);
  });
}

beforeEach(() => {
  H.native = false;
  H.released = false;
  H.deviceTz = "UTC";
  H.realTzCheck = false;
  H.watchSync.mockReset().mockResolvedValue(undefined);
  H.watchClear.mockClear();
  H.clearHeartRateSessionsForUser.mockClear();
  H.clearWatchRunSyncStatus.mockClear();
  H.stopHealthExportReconciler.mockClear();
  H.startHealthExportReconciler.mockClear();
  H.stopWatchRunSyncReconciler.mockClear();
  H.startWatchRunSyncReconciler.mockClear();
  resetFirestore();
  mockAuth.currentUser = null;
  H.authCb = null;
  // Deliberately OPPOSITE darkMode values so "whose document won" is
  // readable off the store, not just inferred from the uid the provider
  // happens to carry over from auth.
  seedFirestore({
    "users/A": { email: "A@x.z", darkMode: true },
    "users/B": { email: "B@x.z", darkMode: false },
  });
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
});
afterEach(() => {
  cleanup();
  resetFirestore();
});

describe("AuthProvider — account switch isolation", () => {
  it("clears native Watch state before exposing a new account", async () => {
    H.native = true;
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    await waitFor(() =>
      expect(H.startHealthExportReconciler).toHaveBeenCalledWith("A")
    );
    await waitFor(() =>
      expect(H.startWatchRunSyncReconciler).toHaveBeenCalledWith("A")
    );

    let finishClear!: () => void;
    const clearB = new Promise<void>((resolve) => (finishClear = resolve));
    H.watchSync.mockImplementation(async (uid) => {
      if (uid === "B") await clearB;
    });
    await emit("B");
    expect(H.watchSync).toHaveBeenCalledWith("B");
    expect(state()).toMatchObject({ u: "null", p: "null", loading: "true" });
    await act(async () => finishClear());
    await waitFor(() => expect(state().u).toBe("B"));
    await waitFor(() =>
      expect(H.startHealthExportReconciler).toHaveBeenCalledWith("B")
    );
    await waitFor(() =>
      expect(H.startWatchRunSyncReconciler).toHaveBeenCalledWith("B")
    );
    expect(H.stopHealthExportReconciler).toHaveBeenCalled();
    expect(H.stopWatchRunSyncReconciler).toHaveBeenCalled();
    expect(H.clearHeartRateSessionsForUser).toHaveBeenCalledWith("A");
    expect(H.clearWatchRunSyncStatus).toHaveBeenCalledWith("A");
  });

  it("opens the account when the Watch is off the release and its cleanup fails", async () => {
    // Native start-up already wipes Watch state when the release is off.
    H.native = true;
    H.watchSync.mockRejectedValue(new Error("plugin unavailable"));
    await emit("A");
    await waitFor(() => expect(state()).toMatchObject({ u: "A", p: "A" }));
    expect(state().watchFailed).toBe("false");
  });

  it("retries a failed Watch cleanup on the release, then asks rather than hangs", async () => {
    H.native = true;
    H.released = true;
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));

    H.watchSync.mockRejectedValue(new Error("native clear failed"));
    await emit("B");
    await waitFor(() => expect(state().watchFailed).toBe("true"), {
      timeout: 5000,
    });
    // Retried before asking, and B is still held back.
    expect(
      H.watchSync.mock.calls.filter(([uid]) => uid === "B").length
    ).toBeGreaterThan(1);
    expect(state()).toMatchObject({ u: "null", p: "null", loading: "true" });

    H.watchSync.mockResolvedValue(undefined);
    await act(async () =>
      screen.getByRole("button", { name: "retry" }).click()
    );
    await waitFor(() => expect(state()).toMatchObject({ u: "B", p: "B" }));
    expect(state().watchFailed).toBe("false");
    expect(H.clearHeartRateSessionsForUser).toHaveBeenCalledWith("A");
  });

  it("saves the device's new zone when the app comes back", async () => {
    H.realTzCheck = true;
    H.deviceTz = "Europe/London";
    seedFirestore({ "users/A": { email: "A@x.z", timezone: "Europe/London" } });
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { updateDocGuarded } = await import("@/lib/firestoreWrite");
    vi.mocked(updateDocGuarded).mockClear();

    // The phone has flown to Tokyo with the app in the background.
    H.deviceTz = "Asia/Tokyo";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(vi.mocked(updateDocGuarded)).toHaveBeenCalledWith(
        expect.anything(),
        { timezone: "Asia/Tokyo" }
      )
    );
    // Once: the profile now holds the new zone.
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(
      vi
        .mocked(updateDocGuarded)
        .mock.calls.filter(([, data]) => "timezone" in (data as object))
    ).toHaveLength(1);
  });

  it("B wins when A's read resolves LAST", async () => {
    deferReads();
    await emit("A");
    await emit("B");
    // Assert the interleaving exists before relying on it — indexing a
    // bare array cannot tell A's read from B's.
    // Awaited, not read synchronously: the provider reaches Firestore
    // through a dynamic import, so the read is issued a tick or more after
    // the auth callback rather than inside it. Reading straight after
    // emit() therefore samples an empty queue on a cold module cache and
    // only passes when some earlier suite happens to have warmed it. The
    // expectation is unchanged and still positive — both reads, in order —
    // so a provider that issued one, none, or the wrong order still fails.
    await waitFor(() => expect(pendingReads()).toEqual(["users/A", "users/B"]));

    await act(async () => {
      expect(releaseRead(1)).toBe(true); // B answers first
    });
    await waitFor(() => expect(state().p).toBe("B"));

    await act(async () => {
      expect(releaseRead(0)).toBe(true); // A answers LATE
    });
    expect(state().p).toBe("B");
    expect(state().u).toBe("B");
  });

  it("lets go of A's held run history on a switch to B and on a sign-out", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    holdRunHistory(
      "A",
      [{ id: "r-1", completedAt: new Date(2026, 9, 1), distance: 5000 }],
      true
    );
    // POSITIVE anchor: A's history is held while A is signed in.
    expect(placingHistory("A")?.runs).toHaveLength(1);
    await emit("B");
    await waitFor(() => expect(placingHistory("A")).toBeNull());

    holdRunHistory("B", [], true);
    expect(placingHistory("B")).not.toBeNull();
    await emit(null);
    await waitFor(() => expect(placingHistory("B")).toBeNull());
  });

  it("A→B clears A's profile immediately, before B hydrates", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));

    // Hold B's read so "before B hydrates" is a real window rather than a
    // race the test happens to win.
    deferReads();
    await emit("B");
    // Same dynamic-import wait as above; the profile assertions below still
    // land inside the held window, which is what "before B hydrates" means.
    await waitFor(() => expect(pendingReads()).toEqual(["users/B"]));
    expect(state().p).toBe("null");
    expect(state().loading).toBe("true");

    await act(async () => {
      expect(releaseRead(0)).toBe(true);
    });
    await waitFor(() => expect(state().p).toBe("B"));
  });

  it("A's read FAILING after B is current does not null B", async () => {
    deferReads();
    await emit("A");
    await emit("B");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A", "users/B"]));

    await act(async () => {
      expect(releaseRead(1)).toBe(true);
    });
    await waitFor(() => expect(state().p).toBe("B"));

    // A's still-in-flight read now rejects. The stale catch must not clear
    // the account that is actually signed in.
    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    expect(state().p).toBe("B");
    expect(state().loading).toBe("false");
  });

  it("same-uid token refresh keeps the rendered profile (no flicker)", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    // A refreshes token (same uid) — profile must NOT blank.
    await emit("A");
    expect(state().p).toBe("A");
    expect(state().loading).toBe("false");
  });
});

/* `profile === null` is true of an account with no profile and of one whose
   profile could not be read. Only the first belongs in setup, where
   finishing replaces the programme: `profileLoad` tells them apart. The
   server read is held and then rejected, since an armed `getDoc` failure
   would be spent on the cache read that comes first. */
describe("AuthProvider — a profile that cannot be read", () => {
  it("a first read that fails with nothing cached is failed, not missing", async () => {
    deferReads();
    await emit("A");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A"]));
    expect(state().load).toBe("loading");

    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    await waitFor(() => expect(state().loading).toBe("false"));
    expect(state().u).toBe("A");
    expect(state().p).toBe("null");
    expect(state().load).toBe("failed");
  });

  it("an account with no profile yet is missing, and goes to setup", async () => {
    await emit("N");
    await waitFor(() => expect(state().loading).toBe("false"));
    expect(state().u).toBe("N");
    expect(state().p).toBe("null");
    expect(state().load).toBe("missing");
  });

  it("a failed read keeps the profile this device had cached", async () => {
    seedCache({ "users/A": { email: "A@x.z", onboardingComplete: true } });
    deferReads();
    await emit("A");
    // Painted from the cache while the server read is still out.
    await waitFor(() => expect(state().p).toBe("A"));
    expect(pendingReads()).toEqual(["users/A"]);

    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    expect(state().p).toBe("A");
    expect(state().load).toBe("ready");
  });

  it("a read that fails on a token refresh keeps the profile already shown", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));

    // The same account comes back through the listener, as a token refresh
    // does, and this time the server does not answer.
    deferReads();
    await emit("A");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A"]));
    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    expect(state().p).toBe("A");
    expect(state().load).toBe("ready");
    expect(state().loading).toBe("false");
  });

  it("reading again after a failure opens the account", async () => {
    deferReads();
    await emit("A");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A"]));
    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    await waitFor(() => expect(state().load).toBe("failed"));

    resumeReads();
    await act(async () => {
      screen.getByText("read profile again").click();
    });
    await waitFor(() => expect(state().p).toBe("A"));
    expect(state().load).toBe("ready");
  });

  it("reading again and failing again stays failed", async () => {
    deferReads();
    await emit("A");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A"]));
    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    await waitFor(() => expect(state().load).toBe("failed"));

    resumeReads();
    failNextFirestore("getDoc", { path: "users/A", code: "unavailable" });
    await act(async () => {
      screen.getByText("read profile again").click();
    });
    expect(unfiredFailures()).toEqual([]);
    expect(state().p).toBe("null");
    expect(state().load).toBe("failed");
  });

  it("another account signing in starts clean of the last one's failure", async () => {
    deferReads();
    await emit("A");
    await waitFor(() => expect(pendingReads()).toEqual(["users/A"]));
    await act(async () => {
      expect(rejectRead(0)).toBe(true);
    });
    await waitFor(() => expect(state().load).toBe("failed"));

    resumeReads();
    await emit("B");
    await waitFor(() => expect(state().p).toBe("B"));
    expect(state().load).toBe("ready");
  });
});

describe("AuthProvider — email sign-up", () => {
  it("sends the verification link at sign-up, so onboarding need not wait for it", async () => {
    const { createUserWithEmailAndPassword } = await import("firebase/auth");
    vi.mocked(createUserWithEmailAndPassword).mockImplementationOnce(
      async () => {
        mockAuth.currentUser = { uid: "N" };
        return { user: { uid: "N", email: "n@example.com" } } as never;
      }
    );
    await act(async () => {
      await H.signUp!("n@example.com", "secret-123");
    });
    await waitFor(() => expect(H.sendInitial).toHaveBeenCalledWith("N"));
    // The document sign-up writes carries no retired field (App1 Q24): the
    // address is Auth's, the streak is the streaks document's.
    const created = readDoc("users/N");
    expect(created).toMatchObject({ uid: "N", subscriptionTier: "free" });
    for (const retired of [
      "email",
      "currentStreak",
      "longestStreak",
      "lastLogDate",
      "adjustCaloriesForTraining",
    ])
      expect(created).not.toHaveProperty(retired);
    expect(created?.program).toEqual({ goal: "recomp", currentPhase: "base" });
    // The public copy still starts the streak at 0.
    expect(readDoc("users/N/public/profile")).toMatchObject({
      currentStreak: 0,
      longestStreak: 0,
    });
  });

  it("still sends the link and counts the sign-up when the profile write fails", async () => {
    const { createUserWithEmailAndPassword } = await import("firebase/auth");
    const { track } = await import("@/lib/lifecycleAnalytics");
    vi.mocked(createUserWithEmailAndPassword).mockImplementationOnce(
      async () => {
        mockAuth.currentUser = { uid: "F" };
        return { user: { uid: "F", email: "f@example.com" } } as never;
      }
    );
    failNextFirestore("commit", { code: "unavailable" });
    // Before: the write's failure was the sign-up's, so no link went and
    // the person was told sign-up failed while being signed in.
    await act(async () => {
      await expect(
        H.signUp!("f@example.com", "secret-123")
      ).resolves.toBeUndefined();
    });
    expect(unfiredFailures()).toEqual([]);
    await waitFor(() => expect(H.sendInitial).toHaveBeenCalledWith("F"));
    expect(track).toHaveBeenCalledWith("account_created", {
      method: "email",
    });
  });
});

describe("AuthProvider — push transition barrier", () => {
  it("keeps a failed Firebase sign-out inside the transition wrapper and preserves the current account", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockRejectedValueOnce(new Error("sign-out unavailable"));
    H.transition.mockClear();
    await act(async () => {
      await expect(H.signOutAction!()).rejects.toThrow("sign-out unavailable");
    });
    expect(H.transition).toHaveBeenCalledOnce();
    expect(state().u).toBe("A");
  });
});

/* Firestore keeps every document an account read in IndexedDB, not split
   by account and not under the rules, and signing out left it there for
   the next person on the browser. A sign-out with nothing left to send
   ends in a reload that clears it (firestoreCacheClear.ts). */
describe("AuthProvider — the device's copy of the signed-out account", () => {
  it("an online sign-out with nothing left to send reloads to clear it, holding the loading screen", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockClear();
    H.reload.mockClear();
    await act(async () => {
      await H.signOutAction!();
    });
    expect(H.reload).toHaveBeenCalledOnce();
    expect(vi.mocked(signOut).mock.invocationCallOrder[0]).toBeLessThan(
      H.reload.mock.invocationCallOrder[0]
    );
    // Login drawn now would take input the reload throws away.
    expect(state().loading).toBe("true");
  });

  it("keeps it, and does not reload, while writes are still waiting to go up", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    H.reload.mockClear();
    H.settled.mockResolvedValueOnce(false);
    await act(async () => {
      await H.signOutAction!();
    });
    expect(H.reload).not.toHaveBeenCalled();
    expect(state().loading).toBe("false");
  });

  it("a failed sign-out lets go of the loading screen and does not reload", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockRejectedValueOnce(new Error("sign-out unavailable"));
    H.reload.mockClear();
    await act(async () => {
      await expect(H.signOutAction!()).rejects.toThrow("sign-out unavailable");
    });
    expect(H.reload).not.toHaveBeenCalled();
    expect(state().loading).toBe("false");
    expect(state().u).toBe("A");
  });

  /* A change confirmed elsewhere while this device stayed signed in: the
     boot that sees Auth carry the noted address clears the note, and
     writes no copy of the address to the profile (App1 Q21). */
  it("a boot that sees the email change landed forgets the note", async () => {
    noteEmailChange("new-address@x.z");
    const { updateDocGuarded } = await import("@/lib/firestoreWrite");
    vi.mocked(updateDocGuarded).mockClear();
    mockAuth.currentUser = { uid: "A", email: "new-address@x.z" } as {
      uid: string;
    };
    await act(async () => {
      H.authCb?.(mockAuth.currentUser);
    });
    await waitFor(() => expect(state().p).toBe("A"));
    await waitFor(() => expect(pendingEmailChange()).toBeNull());
    expect(
      vi
        .mocked(updateDocGuarded)
        .mock.calls.some(([, data]) => "email" in (data as object))
    ).toBe(false);
  });

  /* The note says where an email change is going, for the Login a
     confirmed change signs the phone out to. Someone who signs out
     themselves knows; the next person on the device need not be told. */
  it("signing out forgets a pending email change", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    noteEmailChange("new-address@x.z");
    expect(pendingEmailChange()).toBe("new-address@x.z");
    await act(async () => {
      await H.signOutAction!();
    });
    expect(pendingEmailChange()).toBeNull();
  });
});

describe("AuthProvider — the outgoing account's reminders", () => {
  /* Meal, workout and streak reminders live on the device. Unmounting their
     hooks only stopped the next pass, so the phone kept firing the signed-out
     account's reminders every day. */
  it("signing out cancels them before Firebase signs the account out", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockClear();
    H.cancelAllNotifications.mockClear();
    await act(async () => {
      await H.signOutAction!();
    });
    expect(H.cancelAllNotifications).toHaveBeenCalledOnce();
    expect(H.cancelAllNotifications.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(signOut).mock.invocationCallOrder[0]
    );
  });

  it("clears them again once the account has been left, keeping the next one's", async () => {
    // Its hooks stay mounted until the change reaches the screen, and can
    // set a reminder after the first clearing.
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    H.cancelAllNotifications.mockClear();
    await emit("A");
    expect(H.cancelAllNotifications).not.toHaveBeenCalled();
    await emit("B");
    await waitFor(() =>
      expect(H.cancelAllNotifications).toHaveBeenCalledWith({ keep: "B" })
    );
    H.cancelAllNotifications.mockClear();
    await emit(null);
    await waitFor(() =>
      expect(H.cancelAllNotifications).toHaveBeenCalledWith({})
    );
  });

  it("a failed cancel does not hold the sign-out", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    const { signOut } = await import("firebase/auth");
    vi.mocked(signOut).mockClear();
    H.cancelAllNotifications.mockRejectedValueOnce(new Error("plugin gone"));
    await act(async () => {
      await H.signOutAction!();
    });
    expect(signOut).toHaveBeenCalledOnce();
  });
});

describe("AuthProvider — the theme", () => {
  /* jsdom's phone is in light (src/test/setup.ts). A new account holds no
     `darkMode`, which is following the phone, and one that has picked keeps
     its pick on whichever phone it signs in to. */
  const root = document.documentElement;
  const isDark = () => root.classList.contains("dark");
  const stored = () => localStorage.getItem("tropos-dark-mode");

  it("an account that picked nothing follows the phone", async () => {
    seedFirestore({ "users/A": { email: "A@x.z" } });
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    expect(isDark()).toBe(false);
    expect(stored()).toBe("system");
  });

  it("each account keeps its own pick on a shared phone", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    expect([isDark(), stored()]).toEqual([true, "true"]);
    await emit("B");
    await waitFor(() => expect(state().p).toBe("B"));
    expect([isDark(), stored()]).toEqual([false, "false"]);
  });

  it("leaves the first frame alone until the account has answered", async () => {
    /* It used to be drawn dark on every start, until a profile that said
       light arrived: the flash. */
    root.classList.remove("dark");
    localStorage.setItem("tropos-dark-mode", "false");
    const seen: boolean[] = [];
    const watch = new MutationObserver(() => seen.push(isDark()));
    watch.observe(root, { attributes: true, attributeFilter: ["class"] });
    await emit("B");
    await waitFor(() => expect(state().p).toBe("B"));
    watch.disconnect();
    expect(seen).not.toContain(true);
    expect(stored()).toBe("false");
  });

  it("signing out leaves no theme for the next person", async () => {
    await emit("A");
    await waitFor(() => expect(state().p).toBe("A"));
    await act(async () => {
      await H.signOutAction!();
    });
    expect([isDark(), stored()]).toEqual([false, null]);
  });
});
