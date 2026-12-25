// @vitest-environment jsdom
/**
 * A phone still signed in to an account deleted elsewhere opens on the
 * stored session (`authLaunch.ts`). Firestore says the profile is missing
 * before Auth says the account is gone, and the app opened on setup, "How do
 * you want to train?", until it did. Until the check is over an account like
 * that is loading, not without a profile.
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as { uid: string } | null },
  authCb: null as ((u: { uid: string } | null) => void) | null,
  unchecked: null as string | null,
  listeners: new Set<() => void>(),
}));
vi.mock("@/lib/authLaunch", () => ({
  onStoredSessionChanged: () => () => {},
  uncheckedSession: () => H.unchecked,
  onStoredSessionChecked: (listener: () => void) => {
    H.listeners.add(listener);
    return () => H.listeners.delete(listener);
  },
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
vi.mock("firebase/firestore");
vi.mock("../errorReporting", () => ({ setErrorReportingUid: vi.fn() }));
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
vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { AuthProvider, useAuth, useAuthIdentity } from "../auth";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const drawn: string[] = [];
function Probe() {
  const { profileLoad, loading } = useAuthIdentity();
  const all = useAuth();
  const now = `${profileLoad}/${loading}/${all.profileLoad}/${all.loading}`;
  drawn.push(now);
  return <p data-testid="s">{now}</p>;
}
const shown = () => screen.getByTestId("s").textContent;

async function open(uid: string) {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  H.mockAuth.currentUser = { uid };
  await act(async () => {
    H.authCb?.(H.mockAuth.currentUser);
  });
  await act(() => flushSnapshots());
}
const check = () =>
  act(() => {
    H.unchecked = null;
    for (const listener of [...H.listeners]) listener();
  });

beforeEach(() => {
  resetFirestore();
  drawn.length = 0;
  H.unchecked = null;
  H.mockAuth.currentUser = null;
});
afterEach(cleanup);

it("is loading, not missing, until the stored account is checked", async () => {
  H.unchecked = "A";
  await open("A");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(shown()).toBe("loading/true/loading/true");
  expect(drawn.join()).not.toContain("missing");
  check();
  expect(shown()).toBe("missing/false/missing/false");
});

it("opens at once on a profile that is there", async () => {
  seedFirestore({ "users/A": { email: "A@x.z" } });
  H.unchecked = "A";
  await open("A");
  await waitFor(() => expect(shown()).toBe("ready/false/ready/false"));
});

it("sends someone who has just signed up to setup without waiting", async () => {
  await open("B");
  await waitFor(() => expect(shown()).toBe("missing/false/missing/false"));
});
