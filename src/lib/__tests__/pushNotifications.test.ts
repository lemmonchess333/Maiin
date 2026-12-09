// @vitest-environment jsdom
/**
 * FCM client token lifecycle (packets 17/19). The client goes through the
 * server callables (claimPushDeviceToken / releasePushDeviceToken) — it never
 * writes users/{uid}/devices directly. Every getToken() uses the canonical
 * service-worker registration. A mid-flight account switch aborts as
 * account-changed and never invokes the claim callable under the new account.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.stubEnv("VITE_FIREBASE_VAPID_KEY", "vapid-test-key");

const h = vi.hoisted(() => {
  let uid: string | null = "u1";
  return {
    setUid: (value: string | null) => {
      uid = value;
    },
    claimFn: vi.fn(async () => ({ data: { claimed: true } })),
    releaseFn: vi.fn(async () => ({ data: { released: true } })),
    getToken: vi.fn(async () => "tok123" as string | null),
    deleteToken: vi.fn(async () => true),
    nativeToken: vi.fn(async () => "native-fcm-token"),
    deleteNativeToken: vi.fn(async () => {}),
    nativeAvailable: false,
    nativeGranted: true,
    requestNative: vi.fn(async () => true),
    getReg: vi.fn(async () => ({ id: "canonical-reg" })),
    authMock: {
      get currentUser() {
        return uid ? { uid } : null;
      },
    },
  };
});

vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns: unknown, name: string) =>
    name === "claimPushDeviceToken" ? h.claimFn : h.releaseFn,
}));
vi.mock("firebase/messaging", () => ({
  getMessaging: () => ({}),
  getToken: (...a: unknown[]) => h.getToken(...(a as [])),
  deleteToken: (...a: unknown[]) => h.deleteToken(...(a as [])),
  isSupported: async () => true,
  onMessage: () => () => {},
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/register-sw", () => ({
  getAppServiceWorkerRegistration: (...a: unknown[]) => h.getReg(...(a as [])),
}));
vi.mock("@/lib/firebase", () => ({ app: {}, db: {}, auth: h.authMock }));
/* pushNotifications now takes app/auth from firebaseApp — the half of the
   split that carries no Firestore — and reaches db only through a dynamic
   import at the point of use. */
vi.mock("@/lib/firebaseApp", () => ({ app: {}, auth: h.authMock }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
}));
/* The web unless a test says it is the native app. */
const platform = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => platform.native,
}));
vi.mock("@/lib/nativePush", () => ({
  isNativePushAvailable: () => h.nativeAvailable,
  nativePushPermission: (request?: boolean) =>
    request ? h.requestNative() : Promise.resolve(h.nativeGranted),
  getNativePushToken: () => h.nativeToken(),
  deleteNativePushToken: () => h.deleteNativeToken(),
}));

import { seedFirestore, resetFirestore } from "@/test/firestoreHarness";

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
  platform.native = false;
  h.nativeAvailable = false;
  h.nativeGranted = true;
  h.nativeToken.mockResolvedValue("native-fcm-token");
  h.setUid("u1");
  h.getToken.mockResolvedValue("tok123");
  localStorage.clear();
  Object.defineProperty(globalThis, "Notification", {
    value: { permission: "granted" },
    configurable: true,
    writable: true,
  });
  // jsdom navigator lacks serviceWorker; isPushSupported() needs it present.
  Object.defineProperty(navigator, "serviceWorker", {
    value: { register: vi.fn(), ready: Promise.resolve({}) },
    configurable: true,
    writable: true,
  });
});

async function load() {
  return import("@/lib/pushNotifications");
}

const PUSH_SETTINGS = "users/u1/settings/push";

describe("remote push on the native app", () => {
  it("is offered on the web and hidden on older native binaries without the plugin", async () => {
    const { isRemotePushOffered } = await load();
    expect(isRemotePushOffered()).toBe(true);
    platform.native = true;
    expect(isRemotePushOffered()).toBe(false);
  });

  it("claims an iPhone FCM token without browser APIs or prompting", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    Object.defineProperty(globalThis, "Notification", {
      value: undefined,
      configurable: true,
    });
    const mod = await load();
    expect(mod.isRemotePushOffered()).toBe(true);
    expect(await mod.registerDeviceToken("u1")).toEqual({
      ok: true,
      token: "native-fcm-token",
    });
    expect(h.claimFn).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "native-fcm-token",
        platform: "ios",
        ownerUid: "u1",
      })
    );
    expect(h.getReg).not.toHaveBeenCalled();
    expect(h.getToken).not.toHaveBeenCalled();
    expect(h.requestNative).not.toHaveBeenCalled();
  });

  it("requests native permission only through the explicit permission entry point", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    h.nativeGranted = false;
    const mod = await load();
    expect(await mod.registerDeviceToken("u1")).toMatchObject({
      ok: false,
      reason: "no-permission",
    });
    expect(h.requestNative).not.toHaveBeenCalled();
    expect(await mod.requestRemotePushPermission()).toBe(true);
    expect(h.requestNative).toHaveBeenCalledOnce();
  });

  it("preserves fenced ios release and deletes the local native token only after server success", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    const mod = await load();
    await mod.registerDeviceToken("u1");
    h.releaseFn.mockRejectedValueOnce(new Error("release unavailable"));
    await expect(mod.unregisterDeviceToken("u1")).rejects.toThrow(
      "release unavailable"
    );
    expect(h.deleteNativeToken).not.toHaveBeenCalled();
    await mod.unregisterDeviceToken("u1");
    expect(h.releaseFn).toHaveBeenLastCalledWith(
      expect.objectContaining({ platform: "ios", token: "native-fcm-token" })
    );
    expect(h.deleteNativeToken).toHaveBeenCalledOnce();
    expect(h.deleteToken).not.toHaveBeenCalled();
  });

  it("releases a legacy v2 binding with no platform as web", async () => {
    localStorage.setItem(
      "tropos_fcm_device_tokens:v2",
      JSON.stringify({
        u1: {
          token: "legacy-web-token",
          bindingId: "0123456789abcdef0123456789abcdef",
        },
      })
    );
    const mod = await load();
    await mod.unregisterDeviceToken("u1");
    expect(h.releaseFn).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "web", token: "legacy-web-token" })
    );
  });

  it("lets the iOS plugin present foreground banners without duplicating web notifications", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    const mod = await load();
    const stop = await mod.listenForForegroundPush();
    stop();
    expect(h.getReg).not.toHaveBeenCalled();
  });

  it("ignores a resume/token refresh captured before outgoing-account revocation", async () => {
    seedFirestore({ [PUSH_SETTINGS]: { enabled: true } });
    const mod = await load();
    const generation = mod.getPushTokenLifecycleGeneration();
    mod.invalidatePushTokenLifecycle();
    await mod.refreshDeviceTokenForCurrentUser("u1", generation);
    expect(h.claimFn).not.toHaveBeenCalled();
  });

  it("registers on the web; on the native app it never asks for a token", async () => {
    const { registerDeviceToken, isPushSupported } = await load();
    expect(await registerDeviceToken("u1")).toEqual({
      ok: true,
      token: "tok123",
    });
    expect(h.getToken).toHaveBeenCalledOnce();

    platform.native = true;
    expect(await isPushSupported()).toBe(false);
    expect(await registerDeviceToken("u1")).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(h.getToken).toHaveBeenCalledOnce();
    expect(h.claimFn).toHaveBeenCalledOnce();
  });
});

describe("registerDeviceToken (packet 19 — server-owned)", () => {
  it("claims the token via the callable with the ownerUid + a fresh binding id", async () => {
    const { registerDeviceToken } = await load();
    const result = await registerDeviceToken("u1");
    expect(result).toEqual({ ok: true, token: "tok123" });
    expect(h.claimFn).toHaveBeenCalledTimes(1);
    const claimCall = h.claimFn.mock.calls[0] as unknown[];
    const payload = claimCall[0] as {
      ownerUid: string;
      token: string;
      platform: string;
      bindingId: string;
    };
    expect(payload.ownerUid).toBe("u1");
    expect(payload.token).toBe("tok123");
    expect(payload.platform).toBe("web");
    expect(payload.bindingId).toMatch(/^[a-f0-9]{32}$/);
  });

  it("every getToken uses the canonical service-worker registration", async () => {
    const { registerDeviceToken } = await load();
    await registerDeviceToken("u1");
    expect(h.getReg).toHaveBeenCalled();
    const getTokenCall = h.getToken.mock.calls[0] as unknown[];
    const opts = getTokenCall[1] as {
      serviceWorkerRegistration: unknown;
    };
    expect(opts.serviceWorkerRegistration).toEqual({ id: "canonical-reg" });
  });

  it("returns account-changed and never claims when auth switches mid-getToken", async () => {
    const { registerDeviceToken } = await load();
    // getToken resolves only after we flip the current user to u2.
    h.getToken.mockImplementation(
      () =>
        new Promise((resolve) => {
          h.setUid("u2");
          resolve("tok123");
        })
    );
    const result = await registerDeviceToken("u1");
    expect(result).toEqual({ ok: false, reason: "account-changed" });
    expect(h.claimFn).not.toHaveBeenCalled();
  });

  it("returns no-uid / no-permission without claiming", async () => {
    const mod = await load();
    expect(await mod.registerDeviceToken("")).toEqual({
      ok: false,
      reason: "no-uid",
    });
    (globalThis.Notification as { permission: string }).permission = "denied";
    expect(await mod.registerDeviceToken("u1")).toEqual({
      ok: false,
      reason: "no-permission",
    });
    expect(h.claimFn).not.toHaveBeenCalled();
  });
});

describe("unregisterDeviceToken (packet 19 — fenced release)", () => {
  it("releases the stored binding via the callable and never deletes docs directly", async () => {
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1"); // seeds a stored binding
    h.releaseFn.mockClear();
    await unregisterDeviceToken("u1");
    expect(h.releaseFn).toHaveBeenCalledTimes(1);
    const releaseCall = h.releaseFn.mock.calls[0] as unknown[];
    const payload = releaseCall[0] as { ownerUid: string };
    expect(payload.ownerUid).toBe("u1");
  });

  it("the fallback (no stored binding) getToken also uses the canonical registration", async () => {
    const { unregisterDeviceToken } = await load();
    h.getReg.mockClear();
    await unregisterDeviceToken("u1"); // no stored binding → fallback path
    expect(h.getReg).toHaveBeenCalled();
  });

  it("callable-not-deployed (functions/not-found) does NOT block sign-out", async () => {
    // Issue #1636: the client shipped ahead of a stranded functions
    // deploy. A missing backend can't hold claims, so the fail-closed
    // barrier must not wedge auth transitions behind absent infra.
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1"); // seeds a stored binding
    h.releaseFn.mockRejectedValueOnce(
      Object.assign(new Error("not-found"), { code: "functions/not-found" })
    );
    await expect(unregisterDeviceToken("u1")).resolves.toBeUndefined();
  });

  it("an account being deleted signs out: the deletion removes the claim itself", async () => {
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1");
    h.releaseFn.mockRejectedValueOnce(
      Object.assign(new Error("in-progress deletion"), {
        code: "functions/failed-precondition",
        details: { errorCode: "account-deleting" },
      })
    );
    // Before: this threw, and sign-out stayed refused until the deletion
    // finished.
    await expect(unregisterDeviceToken("u1")).resolves.toBeUndefined();
    // A second try is refused the same way, and signs out the same way.
    h.releaseFn.mockRejectedValueOnce(
      Object.assign(new Error("in-progress deletion"), {
        code: "functions/failed-precondition",
        details: { errorCode: "account-deleting" },
      })
    );
    await expect(unregisterDeviceToken("u1")).resolves.toBeUndefined();
  });

  it("a real release failure still fails closed (throws)", async () => {
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1");
    h.releaseFn.mockRejectedValueOnce(
      Object.assign(new Error("boom"), { code: "functions/internal" })
    );
    await expect(unregisterDeviceToken("u1")).rejects.toThrow("boom");
  });
});

describe("signing out of an account that never turned push on", () => {
  /* Every sign-out releases this device's push token. With no binding
     stored it used to mint a token to release: on the web Firebase's
     getToken asks Notification.requestPermission() while permission is
     "default", so signing out showed the browser's prompt and waited on
     it; on the iPhone the plugin's getToken turns FCM auto-init on for
     good and mints a token over the network, then a claim, a release and
     a delete followed, and a failed claim refused the sign-out. */
  afterEach(() => {
    h.claimFn.mockImplementation(async () => ({ data: { claimed: true } }));
  });

  it("on the web, never asks for notification permission or a token", async () => {
    const requestPermission = vi.fn(async () => "granted");
    Object.defineProperty(globalThis, "Notification", {
      value: { permission: "default", requestPermission },
      configurable: true,
      writable: true,
    });
    // Firebase's getToken asks for permission while it is "default".
    h.getToken.mockImplementation(async () => {
      if (Notification.permission === "default") {
        await Notification.requestPermission();
      }
      return "tok123";
    });
    const { unregisterDeviceToken } = await load();
    await expect(unregisterDeviceToken("u1")).resolves.toBeUndefined();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(h.getToken).not.toHaveBeenCalled();
    expect(h.claimFn).not.toHaveBeenCalled();
    expect(h.releaseFn).not.toHaveBeenCalled();
    expect(h.deleteToken).not.toHaveBeenCalled();
  });

  it("on the iPhone without push allowed, mints no token and sends nothing", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    h.nativeGranted = false;
    // A claim that would fail no longer refuses the sign-out: none is sent.
    h.claimFn.mockRejectedValue(new Error("claim unavailable"));
    const { unregisterDeviceToken } = await load();
    await expect(unregisterDeviceToken("u1")).resolves.toBeUndefined();
    expect(h.nativeToken).not.toHaveBeenCalled();
    expect(h.claimFn).not.toHaveBeenCalled();
    expect(h.releaseFn).not.toHaveBeenCalled();
    expect(h.deleteNativeToken).not.toHaveBeenCalled();
    expect(h.requestNative).not.toHaveBeenCalled();
  });

  it("still releases a stored binding, fail-closed, once permission has gone", async () => {
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1"); // push was on: a binding is stored
    (globalThis.Notification as { permission: string }).permission = "denied";
    h.releaseFn.mockRejectedValueOnce(
      Object.assign(new Error("boom"), { code: "functions/internal" })
    );
    await expect(unregisterDeviceToken("u1")).rejects.toThrow("boom");
    expect(h.deleteToken).not.toHaveBeenCalled();
    await unregisterDeviceToken("u1");
    expect(h.releaseFn).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownerUid: "u1", token: "tok123" })
    );
    expect(h.deleteToken).toHaveBeenCalledOnce();
  });

  it("on the iPhone, still releases a stored binding once permission has gone", async () => {
    platform.native = true;
    h.nativeAvailable = true;
    const { registerDeviceToken, unregisterDeviceToken } = await load();
    await registerDeviceToken("u1");
    h.nativeGranted = false;
    h.nativeToken.mockClear();
    await unregisterDeviceToken("u1");
    expect(h.releaseFn).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "ios", token: "native-fcm-token" })
    );
    expect(h.nativeToken).not.toHaveBeenCalled();
    expect(h.deleteNativeToken).toHaveBeenCalledOnce();
  });
});

describe("refreshDeviceTokenForCurrentUser (consent-gated re-register)", () => {
  /**
   * Untested until 2026-07-26, and untestable by construction: this is the
   * only consumer of the module's Firestore read, and the inline stub
   * hard-coded `getDoc` to a non-existent snapshot. `DEFAULT_PUSH_CONSENT`
   * has `enabled: false`, so the consent gate ALWAYS bailed — the register
   * path below could never be reached whatever the suite did. Seeding a
   * real settings doc is what makes both branches expressible.
   */
  it("re-registers when stored consent has push enabled", async () => {
    seedFirestore({ [PUSH_SETTINGS]: { enabled: true } });
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).toHaveBeenCalledTimes(1);
  });

  it("does nothing when stored consent has push disabled", async () => {
    seedFirestore({ [PUSH_SETTINGS]: { enabled: false } });
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).not.toHaveBeenCalled();
  });

  it("does nothing when no consent doc exists (default is OFF)", async () => {
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).not.toHaveBeenCalled();
  });

  it("never registers for a uid that is not the signed-in user", async () => {
    // Consent is ON for u1, but u2 is signed in: registering would bind
    // THIS device's token to u1 while u2 is the active account.
    //
    // SCOPE, measured rather than assumed. This is an END-TO-END property
    // check; it does NOT pin either uid guard inside
    // `refreshDeviceTokenForCurrentUser`. Mutation showed why: that
    // function has two (`!isCurrentUser(uid)` on entry, and again after
    // the consent read), and removing them ONE AT A TIME leaves this
    // green because the other still returns — and removing BOTH is still
    // green, because `registerDeviceToken` refuses on its own uid check.
    // So the guarantee is real and defended three deep, but the
    // enforcement this test observes lives downstream. Don't read a pass
    // here as cover for editing the guards above.
    seedFirestore({ [PUSH_SETTINGS]: { enabled: true } });
    h.setUid("u2");
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).not.toHaveBeenCalled();
  });
});

describe("refreshing an unchanged token", () => {
  /* Every return to the app refreshes. Releasing and claiming again each
     time left the server a 24-hour revocation fence per return, and past
     64 live fences it refuses a release, which signing out needs. */
  const HOUR = 3_600_000;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-15T08:00:00Z"));
    seedFirestore({ [PUSH_SETTINGS]: { enabled: true } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends nothing while the server's claim of this token is fresh", async () => {
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 70; i++) {
      vi.setSystemTime(new Date(Date.now() + 5 * 60_000));
      await refreshDeviceTokenForCurrentUser("u1");
    }
    expect(h.claimFn).toHaveBeenCalledTimes(1);
    expect(h.releaseFn).not.toHaveBeenCalled();
  });

  it("claims again twice a day, and at once for a new token", async () => {
    const { refreshDeviceTokenForCurrentUser } = await load();
    await refreshDeviceTokenForCurrentUser("u1");
    vi.setSystemTime(new Date(Date.now() + 12 * HOUR));
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.releaseFn).toHaveBeenCalledTimes(1);
    expect(h.claimFn).toHaveBeenCalledTimes(2);

    h.getToken.mockResolvedValue("tok-rotated");
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).toHaveBeenCalledTimes(3);
    expect(h.claimFn).toHaveBeenLastCalledWith(
      expect.objectContaining({ token: "tok-rotated" })
    );
  });

  it("claims again when the last claim was never confirmed", async () => {
    const { refreshDeviceTokenForCurrentUser } = await load();
    h.claimFn.mockRejectedValueOnce(
      Object.assign(new Error("lost"), { code: "functions/unavailable" })
    );
    await refreshDeviceTokenForCurrentUser("u1");
    await refreshDeviceTokenForCurrentUser("u1");
    expect(h.claimFn).toHaveBeenCalledTimes(2);
  });

  it("turning push on in Settings always claims", async () => {
    const { refreshDeviceTokenForCurrentUser, registerDeviceToken } =
      await load();
    await refreshDeviceTokenForCurrentUser("u1");
    await registerDeviceToken("u1");
    expect(h.claimFn).toHaveBeenCalledTimes(2);
  });
});

describe("confirmed-deletion sign-out", () => {
  /* A uid of its own, and not cosmetically. `discardDeletedAccountPushState`
     records the account in a module-level Set that deliberately outlives a
     sign-out — a deleted account must not keep asking the server to release
     a claim that is already gone — so nothing resets it between tests, and
     `vi.clearAllMocks()` cannot.

     Written with "u1", this test therefore tombstoned the uid every other
     test registers and releases, and the three `unregisterDeviceToken`
     tests returned early for the rest of the file. File order hid it: they
     run before this one. `--sequence.shuffle` seed 3 does not, and all
     three fail at once, each reporting a mock that was never called rather
     than the reason it wasn't.

     Two fixes were tried and rejected, both by measurement rather than
     by reading. Resetting modules in `beforeEach` gives the module under
     test a fresh `firebase/firestore` mock while the harness keeps the
     old one, and the consent-gated re-register test breaks instead.
     Simply passing a different uid makes this test VACUOUS — the release
     path is only reached for the SIGNED-IN user, so an unrelated uid
     returns early and the assertion holds whether or not the tombstone
     was recorded. Mutation-checked both ways: dropping the
     `discardDeletedAccountPushState` call fails the test as written
     below, and passes it under that version.

     So the account is deleted AND signed in, which is also what the
     situation actually is at the moment of a confirmed-deletion sign-out.
     `beforeEach` restores "u1" for everyone else. */
  it("keeps repeated sign-out attempts from releasing a tombstoned server account", async () => {
    const { discardDeletedAccountPushState, unregisterDeviceToken } =
      await load();
    h.setUid("u-deleted");
    await discardDeletedAccountPushState("u-deleted");
    await unregisterDeviceToken("u-deleted");
    await unregisterDeviceToken("u-deleted");
    expect(h.releaseFn).not.toHaveBeenCalled();
    expect(h.claimFn).not.toHaveBeenCalled();
  });
});

describe("credential transition registration fencing", () => {
  it.each(["sign-out failed", "sign-in cancelled"])(
    "blocks late native events during transition and resumes after %s",
    async (message) => {
      seedFirestore({ [PUSH_SETTINGS]: { enabled: true } });
      platform.native = true;
      h.nativeAvailable = true;
      const mod = await load();
      let rejectTransition!: (error: Error) => void;
      const operation = new Promise<void>((_resolve, reject) => {
        rejectTransition = reject;
      });
      const transitioning = mod.withPushTokenLifecycleTransition(
        () => operation
      );
      const stopped = expect(transitioning).rejects.toThrow(message);
      const ready = vi.fn(() => {
        void mod.refreshDeviceTokenForCurrentUser("u1");
      });
      const unsubscribe = mod.onPushTokenLifecycleReady(ready);
      await mod.refreshDeviceTokenForCurrentUser("u1");
      expect(await mod.registerDeviceToken("u1")).toMatchObject({
        ok: false,
        reason: "account-changed",
      });
      expect(h.claimFn).not.toHaveBeenCalled();
      rejectTransition(new Error(message));
      await stopped;
      await vi.waitFor(() => expect(h.claimFn).toHaveBeenCalledOnce());
      await mod.waitForPendingPushRegistration("u1");
      expect(ready).toHaveBeenCalledOnce();
      // Completing token registration itself never re-emits lifecycle-ready.
      await Promise.resolve();
      expect(h.claimFn).toHaveBeenCalledOnce();
      unsubscribe();
    }
  );

  it("fences a token read started before a transition and refreshes the account that actually remains", async () => {
    const mod = await load();
    let finishToken!: (token: string) => void;
    h.nativeAvailable = true;
    platform.native = true;
    h.nativeToken.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finishToken = resolve;
      })
    );
    const registering = mod.registerDeviceToken("u1");
    await vi.waitFor(() => expect(h.nativeToken).toHaveBeenCalledOnce());
    await mod.withPushTokenLifecycleTransition(async () => {});
    finishToken("old-fcm-token");
    expect(await registering).toMatchObject({
      ok: false,
      reason: "account-changed",
    });
    expect(h.claimFn).not.toHaveBeenCalled();
  });
});
