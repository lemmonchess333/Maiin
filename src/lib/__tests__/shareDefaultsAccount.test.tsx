// @vitest-environment jsdom
/**
 * The share answer is the ACCOUNT's, end to end.
 *
 * "Share sessions automatically?" decides whether a finished session posts
 * itself. It was kept per device, so Settings on one device could say
 * "Runs are no longer shared" while a phone that had answered "Share
 * publicly" went on posting publicly. The answer is now `shareDefaults` on
 * `users/{uid}`, and every surface reads and writes it there.
 *
 * Run against the real AuthProvider, the real guarded writers and the one
 * Firestore fake (ADR-0009), because every property here is about where
 * the answer lives: a component test with `useAuth` stood in could pass
 * with the answer still on the device. A "device" below is one mount of
 * AuthProvider over its own local storage; the fake's store is the server
 * they share.
 */
import { useState, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

type FakeUser = {
  uid: string;
  emailVerified: boolean;
  providerData: { providerId: string }[];
};

const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as FakeUser | null },
  authCb: null as ((u: FakeUser | null) => void) | null,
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
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_a: unknown, cb: (u: FakeUser | null) => void) => {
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
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/settingsAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/accountSecurity", () => ({ sendVerificationEmail: vi.fn() }));
vi.mock("@/lib/captureTimezone", () => ({
  getDeviceTimezone: () => "UTC",
  shouldUpdateTimezone: () => false,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/socialApi", () => ({
  postActivity: vi.fn(),
  getBlockedUsers: vi.fn().mockResolvedValue([]),
  unblockUser: vi.fn(),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: new Set<string>(),
    ready: true,
    addBlocked: vi.fn(),
    removeBlocked: vi.fn(),
  }),
}));

import { MemoryRouter } from "react-router-dom";
import { AuthProvider, useAuth } from "../auth";
import SettingsPrivacy from "@/pages/settings/SettingsPrivacy";
import SessionShareRow from "@/components/workout/SessionShareRow";
import type { SessionShareAction, ShareOutcome } from "@/lib/sessionPost";
import { savedShareDefault } from "@/lib/shareDefaults";
import { toast } from "@/lib/toast";
import {
  seedFirestore,
  resetFirestore,
  readDoc,
  writeLog,
  deferWrites,
  pendingWrites,
  releaseAllWrites,
  failNextFirestore,
} from "@/test/firestoreHarness";

const UID = "u1";

function user(uid: string): FakeUser {
  return {
    uid,
    emailVerified: true,
    providerData: [{ providerId: "password" }],
  };
}

function seedAccount(uid: string, extra: Record<string, unknown> = {}) {
  seedFirestore({
    [`users/${uid}`]: {
      uid,
      displayName: "Alex",
      onboardingComplete: true,
      ...extra,
    },
  });
}

/** What the account holds now. */
function accountAnswers(uid = UID) {
  return readDoc(`users/${uid}`)?.shareDefaults;
}

/** Settings → Privacy, the real page. */
function SettingsScreen() {
  return (
    <MemoryRouter>
      <SettingsPrivacy />
    </MemoryRouter>
  );
}

/** A finish screen: it appears after the save, long after sign-in. */
function FinishScreen({ action }: { action: SessionShareAction }) {
  const { profile } = useAuth();
  return profile ? <SessionShareRow action={action} /> : null;
}

/** An app left open: what this device holds for runs, a run that
 *  finishes whenever the test says, and Settings opened later. */
function OpenApp({ action }: { action: SessionShareAction }) {
  const { profile } = useAuth();
  const [done, setDone] = useState(false);
  const [settings, setSettings] = useState(false);
  if (!profile) return null;
  return (
    <>
      <p>Runs: {savedShareDefault(profile.shareDefaults, "run") ?? "ask"}</p>
      <button type="button" onClick={() => setDone(true)}>
        Finish a run
      </button>
      <button type="button" onClick={() => setSettings(true)}>
        Open privacy settings
      </button>
      {done && <SessionShareRow action={action} />}
      {settings && <SettingsScreen />}
    </>
  );
}

let sessions = 0;
function finished(type: "run" | "workout"): SessionShareAction {
  const post = vi.fn(
    async (d?: {
      visibility: "followers" | "public";
    }): Promise<ShareOutcome> =>
      d
        ? { status: "posted", visibility: d.visibility, activityId: "act-1" }
        : { status: "declined" }
  );
  return {
    uid: UID,
    type,
    source: { kind: type, id: `session-${++sessions}` },
    post,
  };
}

/** Starts a device: AuthProvider over whatever local storage holds now,
 *  signed in as `uid`. */
async function startDevice(ui: ReactNode, uid = UID) {
  render(<AuthProvider>{ui}</AuthProvider>);
  H.mockAuth.currentUser = user(uid);
  await act(async () => {
    H.authCb?.(H.mockAuth.currentUser);
  });
}

/** Closes the app on this device. The server (the fake's store) stays. */
function closeDevice() {
  cleanup();
  H.mockAuth.currentUser = null;
  H.authCb = null;
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
}

function group(noun: string) {
  return screen.getByRole("radiogroup", {
    name: new RegExp(`default sharing for ${noun}`, "i"),
  });
}

function pick(noun: string, option: string) {
  fireEvent.click(
    within(group(noun)).getByRole("radio", {
      name: new RegExp(`^${option}$`, "i"),
    })
  );
}

function selected(noun: string): string | null {
  const checked = within(group(noun))
    .getAllByRole("radio")
    .find((el) => el.getAttribute("aria-checked") === "true");
  return checked?.textContent ?? null;
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  setOnline(true);
  vi.mocked(toast.error).mockClear();
  H.mockAuth.currentUser = null;
  H.authCb = null;
});
afterEach(() => {
  releaseAllWrites();
  closeDevice();
  resetFirestore();
  setOnline(true);
});

describe("one answer, on the account", () => {
  it("Settings saves it on users/{uid}, one field per type", async () => {
    seedAccount(UID, { shareDefaults: { workout: "followers" } });
    await startDevice(<SettingsScreen />);
    await screen.findByRole("radiogroup", {
      name: /default sharing for runs/i,
    });

    pick("runs", "Never");

    await waitFor(() =>
      expect(accountAnswers()).toEqual({ run: "never", workout: "followers" })
    );
    // One field path per type, through the guarded updateDoc: saving runs
    // does not rewrite workouts.
    expect(writeLog().filter((w) => w.path === `users/${UID}`)).toEqual([
      {
        op: "update",
        path: `users/${UID}`,
        data: { "shareDefaults.run": "never" },
      },
    ]);
  });

  it("a finish screen acts on a change another device made while this one kept the app open", async () => {
    seedAccount(UID, { shareDefaults: { run: "public" } });
    const run = finished("run");
    // This device loads "public" and stays open...
    await startDevice(<OpenApp action={run} />);
    expect(await screen.findByText("Runs: public")).toBeInTheDocument();
    // ...while another device turns runs off.
    seedAccount(UID, { shareDefaults: { run: "never" } });

    // A run finishes here later. The finish screen reads the account
    // before acting on the answer this device loaded.
    fireEvent.click(screen.getByRole("button", { name: "Finish a run" }));

    expect(
      await screen.findByRole("button", { name: "Share this session" })
    ).toBeInTheDocument();
    expect(run.post).not.toHaveBeenCalled();
    expect(screen.getByText("Runs: never")).toBeInTheDocument();
  });

  it("Settings shows an answer another device saved while this one kept the app open", async () => {
    seedAccount(UID, { shareDefaults: { run: "public" } });
    await startDevice(<OpenApp action={finished("run")} />);
    expect(await screen.findByText("Runs: public")).toBeInTheDocument();
    seedAccount(UID, { shareDefaults: { run: "never" } });

    fireEvent.click(
      screen.getByRole("button", { name: "Open privacy settings" })
    );

    await waitFor(() => expect(selected("runs")).toBe("Never"));
    expect(screen.getByText("Runs: never")).toBeInTheDocument();
  });

  it("answering the question saves every type without an answer, and keeps one that has", async () => {
    seedAccount(UID, { shareDefaults: { run: "never" } });
    const workout = finished("workout");
    await startDevice(<FinishScreen action={workout} />);

    expect(
      await screen.findByText(/Applies to every workout from now on/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Share publicly" }));

    await waitFor(() =>
      expect(accountAnswers()).toEqual({ run: "never", workout: "public" })
    );
    expect(workout.post).toHaveBeenCalledWith({
      visibility: "public",
      caption: "",
    });
  });

  it("answering with nothing saved sets runs and workouts together", async () => {
    seedAccount(UID);
    const run = finished("run");
    await startDevice(<FinishScreen action={run} />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Share with followers" })
    );

    await waitFor(() =>
      expect(accountAnswers()).toEqual({
        run: "followers",
        workout: "followers",
      })
    );
  });

  it("a save shows at once, before the write lands", async () => {
    seedAccount(UID, { shareDefaults: { run: "public" } });
    await startDevice(<SettingsScreen />);
    await screen.findByRole("radiogroup", {
      name: /default sharing for runs/i,
    });

    deferWrites();
    pick("runs", "Never");

    expect(selected("runs")).toBe("Never");
    // Issued a tick later, after the provider's Firestore loader.
    await waitFor(() => expect(pendingWrites()).toEqual([`users/${UID}`]));
    expect(selected("runs")).toBe("Never");
    expect(accountAnswers()).toEqual({ run: "public" });
    await act(async () => {
      releaseAllWrites();
    });
    await waitFor(() => expect(accountAnswers()).toEqual({ run: "never" }));
  });

  it("a refused save moves back and says so", async () => {
    seedAccount(UID, { shareDefaults: { run: "public" } });
    await startDevice(<SettingsScreen />);
    await screen.findByRole("radiogroup", {
      name: /default sharing for runs/i,
    });

    failNextFirestore("updateDoc", { path: `users/${UID}` });
    pick("runs", "Never");

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t save your settings. Try again.",
        expect.anything()
      )
    );
    await waitFor(() => expect(selected("runs")).toBe("Public"));
    expect(accountAnswers()).toEqual({ run: "public" });
  });
});
