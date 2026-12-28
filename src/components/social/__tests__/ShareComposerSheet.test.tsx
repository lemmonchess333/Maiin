/** Sharing is session-only unless the user explicitly remembers a choice. */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  beforeAll,
} from "vitest";
import { loadWordFilter } from "@/lib/wordFilter";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from "@testing-library/react";

const h = vi.hoisted(() => ({
  /** AuthProvider's `updateShareDefaults`: the account is where a
   *  remembered choice is saved. */
  save: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/socialApi", () => ({ postActivity: vi.fn() }));
vi.mock("@/lib/sessionDelete", () => ({ recordSharedActivity: vi.fn() }));
// The sheet reads the signed-in user for the verified-email gate; a
// verified account keeps the gate off so these cases test the composer.
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  useAuthUser: () => ({ uid: "u1", emailVerified: true, providerData: [] }),
  useAuthActions: () => ({ updateShareDefaults: h.save }),
  useAuth: () => ({
    user: { uid: "u1", emailVerified: true, providerData: [] },
    updateShareDefaults: h.save,
  }),
}));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: true }),
}));

import ShareComposerSheet from "../ShareComposerSheet";
import {
  compose,
  composeSettled,
  resolveCompose,
  type ActivityPreview,
  type PostRoute,
} from "@/lib/shareComposer";
import { restoreRealTimers } from "@/test/fakeTimers";
import {
  finishShareStart,
  savedShareDefault,
  type ShareDefaults,
} from "@/lib/shareDefaults";

const UID = "u1";

const WORKOUT: ActivityPreview = {
  type: "workout",
  title: "Push Day",
  meta: ["1h 12m", "12,840kg volume"],
};

/** Drives the one-off share's `compose()` call and lets the sheet react. */
function openSheet(uid = UID, preview = WORKOUT) {
  let promise!: Promise<unknown>;
  act(() => {
    promise = compose(uid, preview);
  });
  return promise;
}

/** The answer's reach: "Every workout from now on". */
const every = () =>
  screen.getByRole("radio", { name: /^Every .* from now on$/ });
const one = () => screen.getByRole("radio", { name: /^Just this / });
const isEvery = () => every().getAttribute("aria-checked") === "true";

/** The answers the sheet saved on the account, one call per save. */
function saved(): ShareDefaults[] {
  return h.save.mock.calls.map(
    (call) => (call as unknown[])[0] as ShareDefaults
  );
}

beforeEach(() => {
  localStorage.clear();
  h.save.mockClear();
});
afterEach(() => {
  act(() => resolveCompose(null));
  cleanup();
});

describe("ShareComposerSheet", () => {
  it("starts with a session-only choice and no audience default", () => {
    render(<ShareComposerSheet />);
    void openSheet();
    expect(isEvery()).toBe(false);
    expect(screen.queryByText(/do this by themselves/)).toBeNull();
  });

  it("sharing once does not save a default for the next workout", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Followers" }));
    await expect(first).resolves.toEqual({
      visibility: "followers",
      caption: "",
    });
    expect(saved()).toEqual([]);
    void openSheet();
    expect(isEvery()).toBe(false);
  });

  it("declining once does not suppress the next sharing choice", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Don’t share" }));
    await expect(first).resolves.toBeNull();
    expect(saved()).toEqual([]);
    void openSheet();
    expect(one()).toHaveAttribute("aria-checked", "true");
  });

  it("remembers an audience on the account only after an explicit opt-in and choice", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(every());
    expect(
      screen.getByText(/^Your workouts will do this by themselves/)
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Followers" }));
    await first;
    // Workouts only; runs keep whatever they had.
    expect(saved()).toEqual([{ workout: "followers" }]);
    // The finish screen applies it: the next workout posts with no sheet.
    expect(
      finishShareStart(savedShareDefault(saved()[0], "workout"), false)
    ).toEqual({ kind: "post", visibility: "followers" });
  });

  it("allows an explicit never-share default", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(every());
    fireEvent.click(screen.getByRole("button", { name: "Don’t share" }));
    await expect(first).resolves.toBeNull();
    expect(saved()).toEqual([{ workout: "never" }]);
    expect(
      finishShareStart(savedShareDefault(saved()[0], "workout"), false)
    ).toEqual({ kind: "hold", reason: "never" });
  });

  it("closing after picking every workout never saves a default", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(every());
    fireEvent.keyDown(document, { key: "Escape" });
    await expect(first).resolves.toBeNull();
    expect(saved()).toEqual([]);
    void openSheet();
    expect(isEvery()).toBe(false);
  });

  it("saves run defaults independently after explicit opt-in", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet(UID, {
      ...WORKOUT,
      type: "run",
      title: "Easy run",
    });
    expect(isEvery()).toBe(false);
    fireEvent.click(every());
    expect(
      screen.getByText(/^Your runs will do this by themselves/)
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Don’t share" }));
    await expect(first).resolves.toBeNull();
    expect(saved()).toEqual([{ run: "never" }]);
  });

  it("allows the user to change their mind about remembering", async () => {
    render(<ShareComposerSheet />);
    const first = openSheet();
    fireEvent.click(every());
    fireEvent.click(one());
    fireEvent.click(screen.getByRole("button", { name: "Everyone" }));
    await expect(first).resolves.toEqual({ visibility: "public", caption: "" });
    expect(saved()).toEqual([]);
  });

  it("refuses to render or save defaults when opened for another account", async () => {
    // Cross-account isolation: a composer opened for another uid must never
    // expose that account's workout preview or let the signed-in account post
    // or mutate share defaults on its behalf.
    render(<ShareComposerSheet />);
    const first = openSheet("someone-else");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Push Day")).toBeNull();
    await expect(first).resolves.toBeNull();
    expect(saved()).toEqual([]);
  });
});

describe("ShareComposerSheet — the answer and its post", () => {
  const dialog = () => screen.getByRole("dialog", { hidden: true });
  const followers = () => screen.getByRole("button", { name: "Followers" });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => restoreRealTimers());
  const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms));

  it("keeps the answer lit while the post goes out, ticks it once it is in, then goes", async () => {
    render(<ShareComposerSheet />);
    void openSheet();
    await pass(0);
    fireEvent.click(followers());
    expect(followers()).toHaveAttribute("aria-busy", "true");
    expect(dialog()).toHaveAttribute("data-state", "open");

    act(() => composeSettled(true));
    expect(followers()).not.toHaveAttribute("aria-busy");
    expect(dialog()).toHaveAttribute("data-state", "open");
    await pass(500);
    expect(dialog()).toHaveAttribute("data-state", "closed");
  });

  it("goes at once when the post failed: the finish screen says so", async () => {
    render(<ShareComposerSheet />);
    void openSheet();
    await pass(0);
    fireEvent.click(followers());
    act(() => composeSettled(false));
    expect(dialog()).toHaveAttribute("data-state", "closed");
  });

  it("does not wait on a slow post", async () => {
    render(<ShareComposerSheet />);
    void openSheet();
    await pass(0);
    fireEvent.click(followers());
    await pass(1600);
    expect(dialog()).toHaveAttribute("data-state", "closed");
  });
});

describe("ShareComposerSheet — what the post shows of the route", () => {
  const point = (i: number) => ({ lat: 51.5 + i / 1000, lon: -0.1 });
  const line = [point(0), point(1), point(2)];
  const show = (hidden: PostRoute["hidden"], routePreview = line) => {
    render(<ShareComposerSheet />);
    void openSheet(UID, {
      type: "run",
      title: "Long run",
      meta: ["13.50 km"],
      route: { routePreview, mapLine: routePreview, hidden },
    });
  };

  it.each([
    [200, "Your first and last 200 m are hidden"],
    // Rounded down: never says more is hidden than is.
    [118.7, "Your first and last 110 m are hidden"],
    [0, "Your whole route shows, start and finish too"],
    ["all", "No map: your privacy settings couldn’t load"],
  ] as const)(
    "says it true to the settings and the run: %s",
    (hidden, words) => {
      show(hidden);
      expect(
        screen.getByText(
          (_, el) => el?.tagName === "SPAN" && el.textContent === words
        )
      ).toBeInTheDocument();
    }
  );

  it("draws the shared route, and nothing where none is shared", () => {
    show(200);
    expect(
      screen.getByRole("img", { name: "The route your post shows" })
    ).toBeTruthy();
    act(() => resolveCompose(null));
    cleanup();
    show("all", []);
    expect(
      screen.queryByRole("img", { name: "The route your post shows" })
    ).toBeNull();
  });
});

/**
 * The drain's marker write. Queued items carry the session they are
 * ABOUT; after the drain posts one, it must record the activity id back
 * onto that session — the link `deleteLoggedSession` uses to clear the
 * post. Without this, a share made offline was permanently less
 * deletable than the identical share made online.
 */
describe("drain records the share link", () => {
  beforeEach(async () => {
    // This suite has no global mock reset; these two are shared across
    // its tests, so scrub them here rather than inheriting call counts.
    const { postActivity } = await import("@/lib/socialApi");
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    vi.mocked(postActivity).mockClear();
    vi.mocked(recordSharedActivity).mockClear();
  });

  it("writes the marker for a sourced item, with the posted id", async () => {
    const { enqueueShare } = await import("@/lib/shareComposer");
    const { postActivity } = await import("@/lib/socialApi");
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    vi.mocked(postActivity).mockResolvedValue("act-77");
    enqueueShare(
      UID,
      { type: "run", runName: "Easy 5k" },
      {
        kind: "run",
        id: "r-42",
      }
    );

    render(<ShareComposerSheet />);
    await act(async () => {});

    expect(postActivity).toHaveBeenCalledTimes(1);
    expect(recordSharedActivity).toHaveBeenCalledWith(
      UID,
      { kind: "run", id: "r-42" },
      "act-77"
    );
  });

  it("passes the posted id back, so Undo can take the post back by id", async () => {
    const { enqueueShare, withdrawQueuedShare } =
      await import("@/lib/shareComposer");
    const { postActivity } = await import("@/lib/socialApi");
    vi.mocked(postActivity).mockResolvedValue("act-79");
    enqueueShare(UID, { type: "run" }, { kind: "run", id: "r-43" });

    render(<ShareComposerSheet />);
    await act(async () => {});

    await expect(
      withdrawQueuedShare(UID, { kind: "run", id: "r-43" })
    ).resolves.toEqual({ status: "posted", activityId: "act-79" });
  });

  it("posts a legacy source-less item without attempting a marker", async () => {
    const { enqueueShare } = await import("@/lib/shareComposer");
    const { postActivity } = await import("@/lib/socialApi");
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    vi.mocked(postActivity).mockResolvedValue("act-78");
    enqueueShare(UID, { type: "workout" });

    render(<ShareComposerSheet />);
    await act(async () => {});

    expect(postActivity).toHaveBeenCalledTimes(1);
    expect(recordSharedActivity).not.toHaveBeenCalled();
  });
});

describe("ShareComposerSheet — a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("holds both shares and says why; declining stays open", () => {
    restriction.isRestricted = true;
    render(<ShareComposerSheet />);
    void openSheet();
    expect(screen.getByText("Your account is restricted")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Followers" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Everyone" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Don’t share" })
    ).not.toBeDisabled();
  });
});

/* The word filter as a session that has used it holds it: loaded, so the
   sheet draws on its first render (useWordFilter covers the wait). */
beforeAll(async () => {
  await loadWordFilter();
});
