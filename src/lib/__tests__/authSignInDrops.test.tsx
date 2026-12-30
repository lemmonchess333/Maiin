// @vitest-environment jsdom
/** A sign-in the network drops is sent again by itself. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { render, act, cleanup } from "@testing-library/react";

const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as Record<string, unknown> | null },
  authCb: null as ((u: unknown) => void) | null,
  signInWithApple: null as null | (() => Promise<void>),
  signIn: null as null | ((email: string, password: string) => Promise<void>),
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
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => true }));
vi.mock("@/lib/nativeAuth", () => ({
  getGoogleCredentialNative: vi.fn(),
  getAppleSignInNative: async () => ({
    credential: { providerId: "apple.com" },
    displayName: null,
  }),
}));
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
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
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

import {
  signInWithCredential,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { AuthProvider, useAuth } from "../auth";
import { restoreRealTimers } from "@/test/fakeTimers";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

function Probe() {
  const auth = useAuth();
  useEffect(() => {
    H.signInWithApple = auth.signInWithApple;
    H.signIn = auth.signIn;
  }, [auth.signInWithApple, auth.signIn]);
  return null;
}

const failure = (code: string) =>
  Object.assign(new Error(`Firebase: Error (${code}).`), { code });
const dropped = () => failure("auth/network-request-failed");
const send = vi.mocked(signInWithCredential);

function signedIn() {
  const user = { uid: "u1", displayName: "Sam", photoURL: null };
  H.mockAuth.currentUser = user;
  return { user } as never;
}

/** The sign-in's own answer, with every wait inside it run through. */
async function answer(signIn: () => Promise<void>): Promise<unknown> {
  let result: unknown = "waiting";
  await act(async () => {
    void signIn().then(
      () => (result = "signed in"),
      (error: unknown) => (result = error)
    );
    // The sign-in fetches its code first, which no fake clock moves.
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.dynamicImportSettled();
  });
  return result;
}

beforeEach(() => {
  resetFirestore();
  seedFirestore({ "users/u1": { onboardingComplete: true } });
  localStorage.clear();
  H.mockAuth.currentUser = null;
  H.captureError.mockClear();
  send.mockReset();
  vi.mocked(signInWithEmailAndPassword).mockReset();
  vi.useFakeTimers();
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  resetFirestore();
});

/* The owner's phone, 30 December 2026: Google's sheet closed, the first
   request after it failed with the network fine, and the person was asked
   to go through Google again. */
describe("a sign-in the network drops", () => {
  it("is sent again with the answer Apple or Google gave", async () => {
    send
      .mockRejectedValueOnce(dropped())
      .mockImplementation(async () => signedIn());
    expect(await answer(H.signInWithApple!)).toBe("signed in");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toBe(send.mock.calls[0][1]);
    expect(H.captureError).not.toHaveBeenCalled();
  });

  it("is sent three times, then says so and is reported", async () => {
    send.mockImplementation(async () => {
      throw dropped();
    });
    expect(await answer(H.signInWithApple!)).toMatchObject({
      code: "auth/network-request-failed",
    });
    expect(send).toHaveBeenCalledTimes(3);
    expect(H.captureError).toHaveBeenCalledOnce();
    expect(H.captureError.mock.calls[0][1]).toBe("network");
  });

  it("covers an email and password too", async () => {
    vi.mocked(signInWithEmailAndPassword)
      .mockRejectedValueOnce(dropped())
      .mockImplementation(async () => signedIn());
    expect(await answer(() => H.signIn!("a@b.c", "secret"))).toBe("signed in");
  });

  it("is still the network's when Apple's answer turns out used", async () => {
    send
      .mockRejectedValueOnce(dropped())
      .mockRejectedValueOnce(failure("auth/missing-or-invalid-nonce"));
    expect(await answer(H.signInWithApple!)).toMatchObject({
      code: "auth/network-request-failed",
    });
  });

  it("any other refusal is said at once", async () => {
    send.mockRejectedValueOnce(failure("auth/user-disabled"));
    expect(await answer(H.signInWithApple!)).toMatchObject({
      code: "auth/user-disabled",
    });
    expect(send).toHaveBeenCalledOnce();
  });
});
