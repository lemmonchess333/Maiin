// @vitest-environment jsdom
/**
 * updateProfile offline: the change counts as made at once.
 *
 * The SDK has an offline write on the device the moment it is made and
 * sends it on reconnect, but the promise it returns waits for the server.
 * updateProfile awaited it, so every Settings save offline (heart-rate
 * zones, run fitness, units, every toggle) spun until the connection came
 * back, and the "check your connection" its callers promised never ran
 * (settleWrite.ts). Online nothing changes: a refusal still fails the save.
 *
 * Harness as authProviderAccountSwitch.test.tsx, with the write held open.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { render, screen, act, cleanup, waitFor } from "@testing-library/react";
import type {
  UpdateProfileOptions,
  UpdateProfileResult,
  UserProfile,
} from "../auth";

const H = vi.hoisted(() => ({
  mockAuth: { currentUser: null as { uid: string } | null },
  authCb: null as ((u: { uid: string } | null) => void) | null,
  update: null as
    | null
    | ((
        p: Partial<UserProfile>,
        o?: UpdateProfileOptions
      ) => Promise<UpdateProfileResult>),
  setDoc: vi.fn(async (..._args: unknown[]) => {}),
  toastError: vi.fn(),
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
  signInWithCredential: vi.fn(),
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  signOut: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("../errorReporting", () => ({ setErrorReportingUid: vi.fn() }));
vi.mock("@/lib/firestoreWrite", () => ({
  setDocGuarded: (...args: unknown[]) => H.setDoc(...args),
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
  toast: { error: H.toastError, success: vi.fn() },
}));

import { AuthProvider, useAuth } from "../auth";
import { deleteField } from "firebase/firestore";
import { seedFirestore, resetFirestore } from "@/test/firestoreHarness";

function Probe() {
  const auth = useAuth();
  useEffect(() => {
    H.update = auth.updateProfile;
  }, [auth.updateProfile]);
  return (
    <div
      data-testid="s"
      data-max-hr={String(auth.profile?.maxHeartRate ?? "none")}
      data-sex={auth.profile?.sex ?? "none"}
      data-ready={auth.profile ? "yes" : "no"}
    />
  );
}
const maxHr = () => screen.getByTestId("s").getAttribute("data-max-hr");

const setOnline = (online: boolean) =>
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });

beforeEach(async () => {
  resetFirestore();
  H.setDoc.mockReset().mockResolvedValue(undefined);
  H.toastError.mockClear();
  seedFirestore({ "users/A": { email: "A@x.z", sex: "female" } });
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  H.mockAuth.currentUser = { uid: "A" };
  await act(async () => {
    H.authCb?.(H.mockAuth.currentUser);
  });
  await waitFor(() => expect(H.update).not.toBeNull());
  /* The profile's first read lands after updateProfile exists. A test that
     updated before it would see the read replace the change. */
  await waitFor(() =>
    expect(screen.getByTestId("s").getAttribute("data-ready")).toBe("yes")
  );
});
afterEach(() => {
  cleanup();
  setOnline(true);
  resetFirestore();
});

describe("updateProfile offline", () => {
  it("resolves at once and shows the change while the write waits for the connection", async () => {
    setOnline(false);
    let refuse!: (err: Error) => void;
    H.setDoc.mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        refuse = reject;
      })
    );
    let result: UpdateProfileResult | undefined;
    await act(async () => {
      result = await H.update!({ maxHeartRate: 190 }, { throwOnError: true });
    });
    expect(result).toEqual({ ok: true });
    expect(maxHr()).toBe("190");
    expect(H.toastError).not.toHaveBeenCalled();

    // Refused once back online: said then.
    await act(async () => {
      refuse(new Error("permission-denied"));
    });
    await waitFor(() =>
      expect(H.toastError).toHaveBeenCalledWith(
        "A change you made offline couldn’t be saved. Check your settings.",
        { id: "update-profile-error" }
      )
    );
  });

  it("online, a refusal still fails the save", async () => {
    H.setDoc.mockRejectedValueOnce(new Error("permission-denied"));
    await act(async () => {
      await expect(
        H.update!({ maxHeartRate: 190 }, { throwOnError: true })
      ).rejects.toThrow("permission-denied");
    });
    expect(maxHr()).toBe("none");
  });
});

/* A Settings switch moves where it is tapped, before the server answers
   (`profileAtOnce.ts`). `maxHeartRate` stands in for the setting: the probe
   reads it. */
describe("updateProfile, a setting shown at once", () => {
  const held = () => {
    let land!: () => void;
    let refuse!: (err: Error) => void;
    H.setDoc.mockReturnValueOnce(
      new Promise<void>((resolve, reject) => {
        land = resolve;
        refuse = reject;
      })
    );
    return { land: () => land(), refuse: () => refuse(new Error("denied")) };
  };
  const tap = async (maxHeartRate: number) => {
    let saved!: Promise<UpdateProfileResult>;
    await act(async () => {
      saved = H.update!({ maxHeartRate }, { atOnce: true });
    });
    return () => saved;
  };

  it("shows the change while the save is still on its way", async () => {
    const write = held();
    const saved = await tap(190);
    expect(maxHr()).toBe("190");
    await act(async () => write.land());
    expect(await saved()).toEqual({ ok: true });
    expect(maxHr()).toBe("190");
  });

  it("puts it back, and says so, when the save fails", async () => {
    const write = held();
    const saved = await tap(190);
    await act(async () => write.refuse());
    expect(await saved()).toMatchObject({ ok: false });
    expect(maxHr()).toBe("none");
    expect(H.toastError).toHaveBeenCalledWith(
      "Couldn’t save your settings. Try again.",
      { id: "update-profile-error" }
    );
  });

  it("keeps a second tap when the first one's answer comes late", async () => {
    const first = held();
    const second = held();
    await tap(190);
    await tap(180);
    await act(async () => first.land());
    expect(maxHr()).toBe("180");
    await act(async () => second.land());
    expect(maxHr()).toBe("180");
  });

  it("goes back to what is saved when two taps are both refused", async () => {
    const first = held();
    const second = held();
    await tap(190);
    await tap(180);
    await act(async () => first.refuse());
    expect(maxHr()).toBe("180");
    await act(async () => second.refuse());
    expect(maxHr()).toBe("none");
  });

  it("goes back to the first tap when only the second is refused", async () => {
    const first = held();
    const second = held();
    await tap(190);
    await tap(180);
    await act(async () => first.land());
    await act(async () => second.refuse());
    expect(maxHr()).toBe("190");
  });
});

/* Settings › Profile's Not set takes `sex` off the profile (owner, 22
   November 2026). A `deleteField()` handed in as a value would also have
   landed in the profile the app holds, where every reader would meet it. */
describe("updateProfile's remove", () => {
  const sex = () => screen.getByTestId("s").getAttribute("data-sex");

  it("deletes the field in the same write and drops it from the profile held", async () => {
    expect(sex()).toBe("female");
    let result: UpdateProfileResult | undefined;
    await act(async () => {
      result = await H.update!(
        { gender: "unspecified" },
        { remove: ["sex"], throwOnError: true }
      );
    });
    expect(result).toEqual({ ok: true });
    expect(H.setDoc).toHaveBeenCalledTimes(1);
    const [, data, options] = H.setDoc.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
      unknown,
    ];
    expect(data.gender).toBe("unspecified");
    expect(data.sex).toEqual(deleteField());
    expect(options).toEqual({ merge: true });
    expect(sex()).toBe("none");
  });

  it("keeps the field when the write is refused", async () => {
    H.setDoc.mockRejectedValueOnce(new Error("permission-denied"));
    await act(async () => {
      await expect(
        H.update!(
          { gender: "unspecified" },
          {
            remove: ["sex"],
            throwOnError: true,
          }
        )
      ).rejects.toThrow("permission-denied");
    });
    expect(sex()).toBe("female");
  });
});
