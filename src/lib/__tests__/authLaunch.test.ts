// @vitest-environment jsdom
/**
 * Launching on the stored session (authLaunch.ts), against the real Auth
 * SDK: only the server is faked, at `fetch`.
 */
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  onIdTokenChanged,
  type Auth,
  type User,
} from "firebase/auth";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  SESSION_CHECK_WAIT_MS,
  onStoredSessionChanged,
  onStoredSessionChecked,
  openOnStoredSession,
  uncheckedSession,
} from "../authLaunch";

/* The SDK's Node build keeps the `fetch` it finds as it is imported. */
const server = vi.hoisted(() => {
  const real = globalThis.fetch;
  const calls = {
    fetch: (_url: string): Promise<Response> => Promise.reject(),
  };
  globalThis.fetch = ((url: string) => calls.fetch(url)) as typeof fetch;
  return Object.assign(calls, { real });
});

const API_KEY = "test-key";
let app: FirebaseApp;
let answer: (response: Response) => void;
let lookups: string[];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const account = (over = {}) =>
  json({
    users: [
      {
        localId: "u1",
        email: "new@tropos.test",
        emailVerified: true,
        ...over,
      },
    ],
  });
const refused = (message: string) => json({ error: { message } }, 400);

/** A phone holding a signed-in session, its token live or an hour stale. */
function launch({
  stored = true,
  expired = false,
  verified = true,
} = {}): Auth {
  const persistence = inMemoryPersistence as unknown as {
    new (): Record<string, unknown>;
  };
  class Stored extends persistence {
    constructor() {
      super();
      if (stored)
        (this.storage as Record<string, unknown>)[
          `firebase:authUser:${API_KEY}:${app.name}`
        ] = {
          uid: "u1",
          email: "old@tropos.test",
          emailVerified: verified,
          isAnonymous: false,
          providerData: [],
          stsTokenManager: {
            refreshToken: "refresh",
            accessToken: "access",
            expirationTime: Date.now() + (expired ? -1 : 1) * 3_600_000,
          },
          createdAt: "1",
          lastLoginAt: "1",
          apiKey: API_KEY,
          appName: app.name,
        };
    }
  }
  (Stored as unknown as { type: string }).type = "NONE";
  const auth = initializeAuth(app, { persistence: Stored as never });
  openOnStoredSession(auth);
  return auth;
}

const nextState = (auth: Auth) =>
  new Promise<User | null>((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      resolve(user);
    });
  });

beforeEach(() => {
  app = initializeApp({ apiKey: API_KEY }, `launch-${Math.random()}`);
  lookups = [];
  server.fetch = (url) => {
    lookups.push(url.replace(/\?.*/, ""));
    return new Promise<Response>((resolve) => (answer = resolve));
  };
});
afterEach(async () => {
  await deleteApp(app);
});
afterAll(() => {
  globalThis.fetch = server.real;
});

it("says who is signed in before the server has answered, then takes its answer", async () => {
  const auth = launch();
  const user = await nextState(auth);
  expect(user?.uid).toBe("u1");
  await vi.waitFor(() => expect(lookups).toHaveLength(1));
  expect(lookups[0]).toContain("accounts:lookup");
  answer(account());
  await vi.waitFor(() =>
    expect(auth.currentUser?.email).toBe("new@tropos.test")
  );
});

it("tells Firestore of a new token, and not of the same one", async () => {
  const auth = launch();
  await nextState(auth);
  const tokens = vi.fn();
  onIdTokenChanged(auth, tokens);
  await vi.waitFor(() => expect(tokens).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(lookups).toHaveLength(1));
  answer(account());
  await vi.waitFor(() =>
    expect(auth.currentUser?.email).toBe("new@tropos.test")
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(tokens).toHaveBeenCalledTimes(1);

  // A token refreshed after the check reaches every listener.
  const refreshed = auth.currentUser!.getIdToken(true);
  await vi.waitFor(() => expect(lookups).toHaveLength(2));
  answer(
    json({ access_token: "a.b.c", expires_in: "3600", refresh_token: "r" })
  );
  await refreshed;
  expect(tokens).toHaveBeenCalledTimes(2);
});

it("does not wait for an expired token either", async () => {
  const auth = launch({ expired: true });
  expect((await nextState(auth))?.uid).toBe("u1");
  await vi.waitFor(() => expect(lookups[0]).toContain("/v1/token"));
});

it("refreshes an expired token once for everyone who asks, and says so once", async () => {
  const auth = launch({ expired: true });
  const tokens: (string | undefined)[] = [];
  onIdTokenChanged(auth, (user) =>
    tokens.push((user as unknown as { accessToken?: string })?.accessToken)
  );
  const user = (await nextState(auth))!;
  // Firestore, the verified-email gate and a callable, beside the check.
  const readers = [user.getIdToken(), user.getIdToken(), user.getIdToken()];
  await vi.waitFor(() => expect(lookups.length).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(lookups).toEqual([expect.stringContaining("/v1/token")]);
  answer(
    json({ access_token: "a.b.c", expires_in: "3600", refresh_token: "r" })
  );
  expect(await Promise.all(readers)).toEqual(["a.b.c", "a.b.c", "a.b.c"]);
  await vi.waitFor(() => expect(lookups).toHaveLength(2));
  expect(lookups[1]).toContain("accounts:lookup");
  answer(account());
  await vi.waitFor(() => expect(user.email).toBe("new@tropos.test"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(tokens.filter((token) => token === "a.b.c")).toHaveLength(1);
  expect(lookups).toHaveLength(2);

  // The check over, the SDK's own method is back.
  expect(Object.hasOwn(user, "getIdToken")).toBe(false);
});

it("shares the refresh the SDK forces by itself for an expired token", async () => {
  const auth = launch({ expired: true });
  const tokens: (string | undefined)[] = [];
  onIdTokenChanged(auth, (user) =>
    tokens.push((user as unknown as { accessToken?: string })?.accessToken)
  );
  const user = (await nextState(auth))!;
  // What Firestore's token listener starts (`addAuthTokenListener`): with an
  // expired token it asks at once, and forces it.
  (
    auth as unknown as { _startProactiveRefresh: () => void }
  )._startProactiveRefresh();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(lookups).toEqual([expect.stringContaining("/v1/token")]);
  answer(
    json({ access_token: "a.b.c", expires_in: "3600", refresh_token: "r" })
  );
  await vi.waitFor(() => expect(lookups).toHaveLength(2));
  expect(lookups[1]).toContain("accounts:lookup");
  answer(account());
  await vi.waitFor(() => expect(user.email).toBe("new@tropos.test"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(tokens.filter((token) => token === "a.b.c")).toHaveLength(1);
  (
    auth as unknown as { _stopProactiveRefresh: () => void }
  )._stopProactiveRefresh();
});

// A verified address needs a token that says so, however fresh this one is.
it("lets a forced refresh of a live token through while the check runs", async () => {
  const auth = launch();
  const user = (await nextState(auth))!;
  await vi.waitFor(() => expect(lookups).toHaveLength(1));
  const forced = user.getIdToken(true);
  await vi.waitFor(() => expect(lookups).toHaveLength(2));
  expect(lookups[1]).toContain("/v1/token");
  answer(
    json({ access_token: "d.e.f", expires_in: "3600", refresh_token: "r" })
  );
  expect(await forced).toBe("d.e.f");
});

describe("whether the stored session has been checked", () => {
  // A test before this may have left its check unanswered.
  beforeEach(
    () => vi.waitFor(() => expect(uncheckedSession()).toBeNull(), 5_000),
    6_000
  );

  it("is not until the server answers, and nothing is waiting signed out", async () => {
    const auth = launch();
    const settled = vi.fn();
    const stop = onStoredSessionChecked(settled);
    await nextState(auth);
    expect(uncheckedSession()).toBe("u1");
    await vi.waitFor(() => expect(lookups).toHaveLength(1));
    answer(account());
    await vi.waitFor(() => expect(uncheckedSession()).toBeNull());
    expect(settled).toHaveBeenCalledTimes(1);
    stop();
  });

  it("settles when the server cannot be reached", async () => {
    server.fetch = () => Promise.reject(new TypeError("offline"));
    const auth = launch();
    await nextState(auth);
    await vi.waitFor(() => expect(uncheckedSession()).toBeNull());
    expect(auth.currentUser?.uid).toBe("u1");
  });

  it("waits a few seconds at most", async () => {
    const auth = launch();
    await nextState(auth);
    expect(uncheckedSession()).toBe("u1");
    await vi.waitFor(() => expect(uncheckedSession()).toBeNull(), {
      timeout: SESSION_CHECK_WAIT_MS + 1_000,
      interval: 100,
    });
  }, 10_000);

  it("never says a refused account was checked while it is still signed in", async () => {
    const auth = launch();
    let signedInAtSettle: boolean | null = null;
    const stop = onStoredSessionChecked(() => {
      signedInAtSettle = auth.currentUser !== null;
    });
    await nextState(auth);
    await vi.waitFor(() => expect(lookups).toHaveLength(1));
    answer(refused("USER_NOT_FOUND"));
    await vi.waitFor(() => expect(auth.currentUser).toBeNull());
    expect(signedInAtSettle).not.toBe(true);
    stop();
  });
});

it("says so when the check finds the address verified since", async () => {
  const auth = launch({ verified: false });
  const changed = vi.fn();
  const stop = onStoredSessionChanged(changed);
  expect((await nextState(auth))?.emailVerified).toBe(false);
  await vi.waitFor(() => expect(lookups).toHaveLength(1));
  answer(account());
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(auth.currentUser?.emailVerified).toBe(true);
  stop();
});

it.each(["INVALID_REFRESH_TOKEN", "PROJECT_NUMBER_MISMATCH"])(
  "signs the account out once an expired token is refused with %s",
  async (message) => {
    const auth = launch({ expired: true });
    await nextState(auth);
    await vi.waitFor(() => expect(lookups).toHaveLength(1));
    answer(refused(message));
    await vi.waitFor(() => expect(auth.currentUser).toBeNull());
  }
);

it.each(["USER_DISABLED", "USER_NOT_FOUND", "INVALID_ID_TOKEN"])(
  "signs the account out once the server says %s",
  async (message) => {
    const auth = launch();
    await nextState(auth);
    await vi.waitFor(() => expect(lookups).toHaveLength(1));
    answer(refused(message));
    await vi.waitFor(() => expect(auth.currentUser).toBeNull());
  }
);

it("keeps the session when the server cannot be reached", async () => {
  const auth = launch();
  await nextState(auth);
  await vi.waitFor(() => expect(lookups).toHaveLength(1));
  answer(json({ error: { message: "INTERNAL_ERROR" } }, 503));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(auth.currentUser?.uid).toBe("u1");
});

it("opens signed out with nothing stored, asking nobody", async () => {
  const auth = launch({ stored: false });
  expect(await nextState(auth)).toBeNull();
  expect(lookups).toEqual([]);
});
