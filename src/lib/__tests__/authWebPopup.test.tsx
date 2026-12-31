// @vitest-environment jsdom
/** Google and Apple on the web open a window, on a phone too. The redirect
 *  this used on phones came back to the page signed out, with no error
 *  (owner's iPhone, 30 December 2026). */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { render, act, cleanup } from "@testing-library/react";

const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as Record<string, unknown> | null },
  authCb: null as ((u: unknown) => void) | null,
  signInWithGoogle: null as null | (() => Promise<void>),
  popup: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock("../firebase", () => ({
  auth: H.mockAuth,
  db: {},
  app: {},
  storage: {},
  functions: {},
  firebaseConfig: {},
}));
vi.mock("../firebaseApp", () => ({
  auth: H.mockAuth,
  app: {},
  firebaseConfig: {},
}));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => false }));
vi.mock("@/lib/pushNotifications", () => ({
  withPushTokenLifecycleTransition: (operation: () => Promise<unknown>) =>
    operation(),
  invalidatePushTokenLifecycle: vi.fn(),
  stopListeningForForegroundPush: vi.fn(),
  unregisterDeviceToken: vi.fn().mockResolvedValue(undefined),
  waitForPendingPushRegistration: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/notifications", () => ({
  cancelAllNotifications: vi.fn(async () => {}),
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_a: unknown, cb: (u: unknown) => void) => {
    H.authCb = cb;
    return () => {
      H.authCb = null;
    };
  },
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: H.popup,
  signInWithCredential: vi.fn(),
  updateProfile: vi.fn(),
  fetchSignInMethodsForEmail: vi.fn(),
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  signOut: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("../errorReporting", () => ({
  setErrorReportingUid: vi.fn(),
  captureError: H.captureError,
}));
vi.mock("@/lib/firestoreWrite", () => ({
  setDocGuarded: vi.fn().mockResolvedValue(undefined),
  updateDocGuarded: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/accountSecurity", () => ({
  sendVerificationEmail: vi.fn(),
  sendInitialVerificationEmail: vi.fn(),
}));
vi.mock("@/lib/captureTimezone", () => ({
  getDeviceTimezone: () => "UTC",
  shouldUpdateTimezone: () => false,
}));

import { AuthProvider, useAuth } from "../auth";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import { friendlyAuthError } from "../authErrors";

function Probe() {
  const { signInWithGoogle } = useAuth();
  useEffect(() => {
    H.signInWithGoogle = signInWithGoogle;
  }, [signInWithGoogle]);
  return null;
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  H.popup.mockReset();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) Safari/604.1"
  );
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetFirestore();
});

describe("Google sign-in in an iPhone's browser", () => {
  it("opens the window and finishes", async () => {
    seedFirestore({ "users/u1": { uid: "u1", displayName: "Sam" } });
    H.popup.mockResolvedValue({
      user: { uid: "u1", email: "sam@example.com" },
    });
    await act(async () => {
      await H.signInWithGoogle!();
    });
    expect(H.popup).toHaveBeenCalledOnce();
  });

  it("says so when the browser blocks the window", async () => {
    H.popup.mockRejectedValue(
      Object.assign(new Error("Firebase: Error (auth/popup-blocked)."), {
        code: "auth/popup-blocked",
      })
    );
    const failed = await H.signInWithGoogle!().then(
      () => "",
      (err: Error) => err.message
    );
    expect(friendlyAuthError(failed)).toMatch(/pop-?ups/i);
  });
});
