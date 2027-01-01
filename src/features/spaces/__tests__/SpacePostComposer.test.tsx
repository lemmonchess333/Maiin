/**
 * SpacePostComposer — starting a draft with the latest session attached.
 *
 * An empty space's "Share your last session" and the post-race hand-off
 * open the composer with `attachLatest`. The newest session is attached
 * as soon as the list arrives; removing it or picking another sticks for
 * the draft; and the post carries the attached session's snapshot.
 */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  beforeAll,
} from "vitest";
import { createRequire } from "node:module";
import { loadWordFilter } from "@/lib/wordFilter";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: { displayName: "Sam", uid: "viewer" } as Record<string, unknown>,
  user: {
    uid: "viewer",
    emailVerified: true,
    providerData: [{ providerId: "password" }],
  },
}));

vi.mock("firebase/firestore");
/** Whose account is signed in when a call is made. */
const auth = vi.hoisted(() => ({ currentUser: { uid: "viewer" } }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth }));
const server = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  /* Every call names the account it is for; the rest is the post. */
  httpsCallable:
    (_functions: unknown, name: string) =>
    ({ expectedUid, ...data }: Record<string, unknown>) => {
      expect(expectedUid).toBe("viewer");
      return server.publish(name, data);
    },
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: h.user,
    profile: h.profile,
  }),
  useUid: () => "viewer",
}));
const photo = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock("@/lib/spacePhotoUpload", () => ({
  uploadSpacePostPhoto: photo.upload,
}));
vi.mock("@/hooks/useEmailVerificationGate", () => ({
  useEmailVerificationGate: () => ({
    needsVerification: false,
    recheck: vi.fn(),
  }),
}));

import { MemoryRouter, useLocation } from "react-router-dom";
import FeedSpaceComposer from "../FeedSpaceComposer";
import SpacePostComposer from "../SpacePostComposer";
import { toast } from "@/lib/toast";
import { PhotoRefusedError, PHOTO_REFUSED_MESSAGE } from "@/lib/photoScreen";
import type { RecentSession } from "../useRecentSessions";
import {
  allPaths,
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { haversine } from "@/lib/gps";
import { ROUTE_WITHHELD_NOTE } from "@/lib/privacyZones";
import { RESTRICTED_REASON, RESTRICTED_TOAST } from "@/lib/accountRestriction";

const RUN: RecentSession = {
  kind: "run",
  run: {
    id: "r1",
    distance: 10000,
    duration: 3521,
    avgPace: 352,
    elevationGain: 40,
    calories: 640,
    activityType: "run",
    completedAt: new Date(2026, 8, 23, 8),
    relativeEffort: null,
  },
};
const WORKOUT = {
  kind: "workout",
  workout: {
    id: "w1",
    date: "2026-09-22",
    durationMinutes: 50,
    exercises: [
      {
        exerciseId: "bench-press",
        exerciseName: "Bench Press",
        sets: [{ setNumber: 1, reps: 5, weightKg: 80 }],
      },
    ],
  },
} as unknown as RecentSession;

function renderComposer(props: {
  sessions: RecentSession[];
  attachLatest?: boolean;
  onPosted?: () => void;
}) {
  return render(
    <SpacePostComposer
      spaceId="womens-running"
      open
      onOpenChange={() => {}}
      onPosted={() => {}}
      {...props}
    />
  );
}

const { normaliseSpacePost } = createRequire(import.meta.url)(
  "../../../../functions/lib/spacePostPublish.js"
) as {
  normaliseSpacePost: (
    data: unknown,
    who: { uid: string; spaceIds: string[] }
  ) => { postId: string };
};

/** Every post sent, in order. */
const sent = () =>
  server.publish.mock.calls.map(([, data]) => data as Record<string, unknown>);

beforeEach(() => {
  resetFirestore();
  h.profile = { displayName: "Sam", uid: "viewer" };
  auth.currentUser = { uid: "viewer" };
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  server.publish.mockReset().mockImplementation(async (name, data) => {
    expect(name).toBe("publishSpacePostCallable");
    // As the wire carries it: nothing undefined survives.
    const { postId } = normaliseSpacePost(JSON.parse(JSON.stringify(data)), {
      uid: "viewer",
      spaceIds: ["womens-running"],
    });
    return { data: { postId, repeated: false } };
  });
});
afterEach(() => {
  cleanup();
  // The app never writes a post itself.
  expect(allPaths().filter((p) => p.startsWith("spaces/"))).toEqual([]);
});

const type = (text: string) =>
  fireEvent.change(screen.getByLabelText("Post body"), {
    target: { value: text },
  });
const post = () =>
  fireEvent.click(
    screen.getByRole("button", { name: "Post to Women's Running" })
  );

/** Types a body, posts, and returns the post sent. */
async function postAndRead(): Promise<Record<string, unknown>> {
  type("Morning loop.");
  post();
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Posted"));
  expect(sent()).toHaveLength(1);
  return sent()[0];
}

describe("SpacePostComposer — a run's route", () => {
  /* Twenty points due north, about 280 m apart: the shape the run
     history's sampled preview has. The first and last are where the run
     started and finished, which for most runs is the runner's door. */
  const ROUTE = Array.from({ length: 20 }, (_, i) => ({
    lat: 51.5 + i * 0.0025,
    lon: -0.12,
  }));
  const ROUTED_RUN: RecentSession = {
    kind: "run",
    run: { ...(RUN as { run: object }).run, routePreview: ROUTE },
  } as RecentSession;

  it("can post just the run stats without a route", async () => {
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    expect(screen.getByText("Start and finish hidden")).toBeVisible();
    const toggle = screen.getByRole("switch", { name: "Include route" });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.queryByRole("img", { name: "Run route map" })).toBeNull();
    const post = await postAndRead();
    expect(post.activity).toMatchObject({
      type: "run",
      distance: 10000,
      duration: 3521,
    });
    expect(post.activity).not.toHaveProperty("routePreview");
    expect(post.activity).not.toHaveProperty("routeEnds");
  });

  it("respects removing the route from a retry and never writes the location fields", async () => {
    server.publish.mockRejectedValueOnce(
      Object.assign(new Error("offline"), { code: "functions/unavailable" })
    );
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    type("Morning loop");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("switch", { name: "Include route" }));
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [first, second] = sent();
    expect(first.activity).toHaveProperty("routePreview");
    expect(second.activity).not.toHaveProperty("routePreview");
    expect(second.activity).not.toHaveProperty("routeEnds");
    expect(second.postId).toBe(first.postId);
  });

  it("a committed run with a lost reply stays one post when the retry omits the route", async () => {
    // Model the server transaction. A repeat returns the existing post unchanged.
    vi.mocked(toast.error).mockReturnValueOnce("first-post");
    const saved = new Map<string, Record<string, unknown>>();
    server.publish.mockImplementation(async (_name, data) => {
      const key = data.spaceId + "/" + data.postId;
      if (saved.has(key))
        return { data: { postId: data.postId, repeated: true } };
      saved.set(key, data);
      if (saved.size === 1)
        throw Object.assign(new Error("Reply lost"), {
          code: "functions/unavailable",
        });
      return { data: { postId: data.postId, repeated: false } };
    });
    const onPosted = vi.fn();
    render(
      <MemoryRouter>
        <SpacePostComposer
          spaceId="womens-running"
          open
          onOpenChange={() => {}}
          onPosted={onPosted}
          sessions={[ROUTED_RUN]}
          attachLatest
        />
      </MemoryRouter>
    );
    type("Morning loop");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("switch", { name: "Include route" }));
    type("Morning loop without a map");
    post();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(saved.size).toBe(1);
    expect(toast.dismiss).toHaveBeenCalledWith("first-post");
    const [first, second] = sent();
    expect(second.postId).toBe(first.postId);
    expect(second.activity).not.toHaveProperty("routePreview");
    expect(second.activity).not.toHaveProperty("routeEnds");
    expect([...saved.values()][0].activity).toHaveProperty("routePreview");
    const link = await screen.findByRole("link", {
      name: "View original post",
    });
    expect(link).toHaveAttribute(
      "href",
      "/space/womens-running/post/" + first.postId
    );
    expect(screen.getByText(/Delete post/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Post to/ })).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(onPosted).not.toHaveBeenCalled();
  });

  function routeOf(post: Record<string, unknown>) {
    return (post.activity as { routePreview?: { lat: number }[] })
      .routePreview!;
  }

  it("leaves out the start and the finish, as a shared run in the feed does", async () => {
    // Space posts can be read by any signed-in account, so the privacy
    // setting's default (ends hidden) applies here too.
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    const route = routeOf(await postAndRead());

    expect(route.length).toBeGreaterThan(1);
    expect(route[0].lat).toBeGreaterThan(ROUTE[0].lat);
    expect(route.at(-1)!.lat).toBeLessThan(ROUTE.at(-1)!.lat);
  });

  it("hides the ends when the setting is on", async () => {
    h.profile = { ...h.profile, hideSharedRouteEnds: true };
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    const route = routeOf(await postAndRead());

    expect(route[0].lat).toBeGreaterThan(ROUTE[0].lat);
    expect(route.at(-1)!.lat).toBeLessThan(ROUTE.at(-1)!.lat);
  });

  it("keeps the whole route when the runner has turned the setting off", async () => {
    h.profile = { ...h.profile, hideSharedRouteEnds: false };
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    const route = routeOf(await postAndRead());

    expect(route[0]).toEqual(ROUTE[0]);
    expect(route.at(-1)).toEqual(ROUTE.at(-1));
  });

  /* A zone the runner added after saving the run: the stored route was cut
     without it, so only the post can cut it. Mid-route, 300 m across, which
     takes in three of the route's points. */
  const LATER_ZONE = {
    name: "Work",
    lat: ROUTE[10].lat,
    lon: ROUTE[10].lon,
    radiusMeters: 300,
  };

  it.each([
    ["with the ends hidden", undefined],
    ["with the ends shown", false],
  ])(
    "cuts a privacy zone added after the run was saved, %s",
    async (_, hideSharedRouteEnds) => {
      h.profile = { ...h.profile, hideSharedRouteEnds };
      seedFirestore({ "users/viewer/privacyZones/work": LATER_ZONE });
      renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
      const route = routeOf(await postAndRead()) as {
        lat: number;
        lon: number;
        breakBefore?: boolean;
      }[];

      expect(route.length).toBeGreaterThan(1);
      for (const p of route) {
        expect(
          haversine(p.lat, p.lon, LATER_ZONE.lat, LATER_ZONE.lon)
        ).toBeGreaterThan(LATER_ZONE.radiusMeters);
      }
      // The two sides of the zone are drawn apart, not joined across it.
      expect(route.some((p) => p.breakBefore)).toBe(true);
      expect(screen.queryByText(ROUTE_WITHHELD_NOTE)).toBeNull();
    }
  );

  it("posts no route while the privacy zones are still loading, and says so", async () => {
    // Only the cache has answered: an empty cache is not evidence that no
    // zone is set.
    setSnapshotMetadata("users/viewer/privacyZones", { fromCache: true });
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    expect(
      screen.getByText(
        "Checking route privacy. If you post now, the route stays private."
      )
    ).toBeVisible();
    expect(screen.queryByText(ROUTE_WITHHELD_NOTE)).toBeNull();
    expect(screen.queryByRole("switch", { name: "Include route" })).toBeNull();
    expect(screen.queryByRole("img", { name: "Run route map" })).toBeNull();

    const post = await postAndRead();
    expect(post.activity).toMatchObject({ type: "run", distance: 10000 });
    expect(post.activity).not.toHaveProperty("routePreview");
  });

  it("posts no route when the privacy zones cannot be read, and says so", async () => {
    failNextFirestore("onSnapshot", { path: "users/viewer/privacyZones" });
    renderComposer({ sessions: [ROUTED_RUN], attachLatest: true });
    expect(unfiredFailures()).toEqual([]);
    expect(screen.getByText(ROUTE_WITHHELD_NOTE)).toBeInTheDocument();

    const post = await postAndRead();
    expect(post.activity).toMatchObject({ type: "run", distance: 10000 });
    expect(post.activity).not.toHaveProperty("routePreview");
  });
});

describe("SpacePostComposer — a post that does not go up", () => {
  const refuse = (code: string, message = "x", details?: unknown) =>
    server.publish.mockRejectedValueOnce(
      Object.assign(new Error(message), { code: `functions/${code}`, details })
    );

  // The server's refusals are written for the author, so they are shown as
  // they are; anything else is a failure that may clear.
  it.each([
    [
      "failed-precondition",
      "Join the space to post in it.",
      "Join the space to post in it.",
    ],
    [
      "resource-exhausted",
      "Too many posts. Try again in a few minutes.",
      "Too many posts. Try again in a few minutes.",
    ],
    ["unavailable", "UNAVAILABLE", "Couldn’t confirm your post."],
    ["internal", "INTERNAL", "Couldn’t confirm your post."],
  ])("%s: says %s", async (code, message, shown) => {
    refuse(code, message);
    renderComposer({ sessions: [] });
    type("Hello");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(shown));
    // The words are still there to try again with.
    expect(screen.getByLabelText("Post body")).toHaveValue("Hello");
  });

  it("tells a restricted account so", async () => {
    refuse("permission-denied", "x", { reason: RESTRICTED_REASON });
    renderComposer({ sessions: [] });
    type("Hello");
    post();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        RESTRICTED_TOAST,
        expect.anything()
      )
    );
  });

  it("keeps an unanswered post ID even after changing the words", async () => {
    refuse("unavailable");
    refuse("unavailable");
    renderComposer({ sessions: [] });
    type("Hello");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    type("Hello again");
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const ids = sent().map((p) => p.postId);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
  });

  it("tries a run cut by a privacy zone as the same post, however the cut falls", async () => {
    // Fifty points north, one every 220 m or so, and a zone in the middle.
    const routePreview = Array.from({ length: 50 }, (_, i) => ({
      lat: 51.5 + i * 0.002,
      lon: -0.12,
    }));
    const routed = {
      kind: "run",
      run: { ...(RUN as { run: object }).run, routePreview },
    } as RecentSession;
    seedFirestore({
      "users/viewer/privacyZones/work": {
        name: "Work",
        ...routePreview[25],
        radiusMeters: 300,
      },
    });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    refuse("unavailable");
    renderComposer({ sessions: [routed], attachLatest: true });
    type("Hello");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    random.mockReturnValue(0.99);
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [first, second] = sent();
    expect(second.activity).not.toEqual(first.activity);
    expect(second.postId).toBe(first.postId);
  });

  it("sends nothing offline, and keeps the words", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderComposer({ sessions: [] });
    type("Hello");
    post();
    expect(toast.error).toHaveBeenCalledWith(
      "Posts need a connection. Try again when you’re back online."
    );
    expect(sent()).toEqual([]);
    expect(screen.getByLabelText("Post body")).toHaveValue("Hello");
    online.mockRestore();
  });
});

/* The card's Edit post (owner, 29 December 2026). What the server does with
   an edit is functions/__tests__/spacePostEdit.test.js; here it answers with
   its own check of what was sent. */
describe("SpacePostComposer — editing a post", () => {
  const FIRST = "20 km, easy.";
  const onEdited = vi.fn();
  const onStale = vi.fn();
  const onOpenChange = vi.fn();
  const save = () => screen.getByRole("button", { name: "Save" });
  const { normaliseSpacePostEdit } = createRequire(import.meta.url)(
    "../../../../functions/lib/spacePostEdit.js"
  ) as {
    normaliseSpacePostEdit: (
      data: unknown,
      where: { spaceIds: string[] }
    ) => { body: string };
  };

  const ui = (body = FIRST) => (
    <SpacePostComposer
      spaceId="womens-running"
      open
      onOpenChange={onOpenChange}
      sessions={[RUN]}
      attachLatest
      editing={{ postId: "p1", body, onEdited, onStale }}
    />
  );

  beforeEach(() => {
    onEdited.mockReset();
    onStale.mockReset();
    onOpenChange.mockReset();
    server.publish.mockImplementation(async (name, data) => {
      expect(name).toBe("editSpacePostCallable");
      const { body } = normaliseSpacePostEdit(data, {
        spaceIds: ["womens-running"],
      });
      return { data: { body, edited: true } };
    });
  });

  it("opens with the post's words, and offers nothing else to change", () => {
    render(ui());
    expect(screen.getByRole("dialog", { name: "Edit post" })).toBeVisible();
    expect(screen.getByLabelText("Post body")).toHaveValue(FIRST);
    expect(screen.queryByLabelText("Post title")).toBeNull();
    expect(screen.queryByText("Photo")).toBeNull();
    expect(screen.queryByText("Attach a session")).toBeNull();
    expect(screen.queryByText("10.0 km run")).toBeNull();
    // Nothing has changed yet, so there is nothing to save.
    expect(save()).toBeDisabled();
    type(` ${FIRST} `);
    expect(save()).toBeDisabled();
  });

  it("sends the new words with the ones it opened with, then closes", async () => {
    render(ui());
    type("  21 km, easy.  ");
    fireEvent.click(save());
    await waitFor(() =>
      expect(onEdited).toHaveBeenCalledWith({
        body: "21 km, easy.",
        edited: true,
      })
    );
    expect(sent()).toEqual([
      {
        spaceId: "womens-running",
        postId: "p1",
        body: "21 km, easy.",
        previousBody: FIRST,
      },
    ]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toast.success).toHaveBeenCalledWith("Post updated");
    expect(onStale).not.toHaveBeenCalled();
  });

  it("says objectionable words before they are sent", () => {
    render(ui());
    type("sh1t run");
    expect(
      screen.getByText(
        "This post contains objectionable language. Reword it and try again."
      )
    ).toBeVisible();
    expect(save()).toBeDisabled();
  });

  it.each([
    [
      "changed on another device",
      "aborted",
      "This post has changed since you opened it.",
    ],
    ["deleted meanwhile", "not-found", "This post has been deleted."],
  ])(
    "a post %s: says so, reads it again and keeps the words typed",
    async (_label, code, message) => {
      server.publish.mockRejectedValue(
        Object.assign(new Error(message), { code: `functions/${code}` })
      );
      const { rerender } = render(ui());
      type("Mine.");
      fireEvent.click(save());
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
      expect(onStale).toHaveBeenCalledTimes(1);
      expect(onEdited).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalled();

      // The page has the newer words now; the sheet still holds these, and
      // still says which words they were written over.
      rerender(ui("Theirs."));
      expect(screen.getByLabelText("Post body")).toHaveValue("Mine.");
      fireEvent.click(save());
      await waitFor(() => expect(sent()).toHaveLength(2));
      expect(sent()[1].previousBody).toBe(FIRST);
    }
  );

  it("keeps the words when the server cannot be reached", async () => {
    server.publish.mockRejectedValueOnce(
      Object.assign(new Error("INTERNAL"), { code: "functions/internal" })
    );
    render(ui());
    type("21 km, easy.");
    fireEvent.click(save());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t save your changes. Try again."
      )
    );
    expect(onStale).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Post body")).toHaveValue("21 km, easy.");
    fireEvent.click(save());
    await waitFor(() => expect(onEdited).toHaveBeenCalled());
  });
});

const recent = vi.hoisted(() => vi.fn(() => [] as RecentSession[]));
vi.mock("../useRecentSessions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useRecentSessions")>()),
  useRecentSessions: recent,
}));

describe("Posting from the joined Spaces feed", () => {
  function Location() {
    const { pathname, search } = useLocation();
    return (
      <output>
        {pathname}
        {search}
      </output>
    );
  }
  const feed = (ids: string[], refresh = vi.fn(async () => {})) => (
    <MemoryRouter>
      <FeedSpaceComposer ids={ids} onRefresh={refresh} />
      <Location />
    </MemoryRouter>
  );
  it("does not load sessions while browsing and never retargets a draft after a membership change", async () => {
    recent.mockClear();
    const refresh = vi.fn(async () => {});
    const { rerender } = render(feed(["womens-running", "runners"], refresh));
    expect(recent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Write a post…/ }));
    expect(screen.getByText("Visible to everyone on Tropos")).toBeVisible();
    expect(recent).toHaveBeenCalled();
    type("Morning loop.");
    const choose = () =>
      screen.getByRole("combobox", { name: "Post destination" });
    expect(choose()).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Choose a Space" })
    ).toBeDisabled();
    fireEvent.change(choose(), { target: { value: "runners" } });
    expect(
      screen.getByRole("button", { name: "Post to Runners" })
    ).toBeEnabled();
    rerender(feed(["womens-running"], refresh));
    expect(choose()).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Choose a Space" })
    ).toBeDisabled();
    expect(screen.getByLabelText("Post body")).toHaveValue("Morning loop.");
    fireEvent.change(choose(), { target: { value: "womens-running" } });
    post();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject([
      { spaceId: "womens-running", body: "Morning loop." },
    ]);
    expect(sent()[0]).not.toHaveProperty("activity");
  });
  it("holds the original Space through timeouts, refusals and membership changes", async () => {
    server.publish
      .mockRejectedValueOnce({ code: "functions/deadline-exceeded" })
      .mockRejectedValueOnce({ code: "functions/resource-exhausted" });
    const { rerender } = render(feed(["womens-running", "runners"]));
    fireEvent.click(screen.getByRole("button", { name: /Write a post…/ }));
    const choose = () => screen.getByLabelText("Post destination");
    fireEvent.change(choose(), { target: { value: "womens-running" } });
    type("Hello");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(choose()).toBeDisabled();
    expect(screen.getByText(/may already be visible/)).toBeVisible();
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(choose()).toBeDisabled();
    rerender(feed(["runners"]));
    expect(
      screen.getByRole("button", { name: "Choose a Space" })
    ).toBeDisabled();
    rerender(feed(["womens-running", "runners"]));
    post();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(new Set(sent().map((p) => p.postId)).size).toBe(1);
    expect(sent().every((p) => p.spaceId === "womens-running")).toBe(true);
  });

  it("keeps the destination editable after a definite first refusal", async () => {
    server.publish.mockRejectedValueOnce({
      code: "functions/failed-precondition",
    });
    render(feed(["womens-running", "runners"]));
    fireEvent.click(screen.getByRole("button", { name: /Write a post…/ }));
    const choose = screen.getByLabelText("Post destination");
    fireEvent.change(choose, { target: { value: "womens-running" } });
    type("Morning miles");
    post();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(choose).toBeEnabled();
    fireEvent.change(choose, { target: { value: "runners" } });
    expect(
      screen.getByRole("button", { name: "Post to Runners" })
    ).toBeEnabled();
  });

  it("opens the picker without attaching a session until selected, and opens the destination beyond the feed limit", async () => {
    recent.mockReturnValue([WORKOUT]);
    const refresh = vi.fn(async () => {});
    render(
      feed(
        ["runners", "lifters", "a", "b", "c", "d", "womens-running"],
        refresh
      )
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Write a post with a session" })
    );
    expect(
      screen.queryByRole("button", { name: "Remove attached session" })
    ).toBeNull();
    fireEvent.click(screen.getByText("Bench Press"));
    expect(screen.getByText("kg volume")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Post destination"), {
      target: { value: "womens-running" },
    });
    await postAndRead();
    await screen.findByText("/space/womens-running?view=posts");
    expect(refresh).not.toHaveBeenCalled();
    expect(sent()[0].activity).toMatchObject({
      exerciseCount: 1,
      leadExerciseId: "bench-press",
    });
    recent.mockReturnValue([]);
  });
  it("opens with the photo selected from the feed and releases its preview on removal", () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: () => "blob:photo",
      revokeObjectURL: revoke,
    });
    try {
      const { container } = render(feed(["womens-running"]));
      const picker = container.querySelector('input[type="file"]')!;
      const click = vi.spyOn(picker as HTMLInputElement, "click");
      fireEvent.click(
        screen.getByRole("button", { name: "Write a post with a photo" })
      );
      expect(click).toHaveBeenCalledOnce();
      fireEvent.change(picker, {
        target: {
          files: [new File(["jpeg"], "test.jpg", { type: "image/jpeg" })],
        },
      });
      expect(screen.getByAltText("Attachment preview")).toHaveAttribute(
        "src",
        "blob:photo"
      );
      expect(screen.queryByLabelText("Post destination")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Post to Women's Running" })
      ).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
      expect(revoke).toHaveBeenCalledWith("blob:photo");
      expect(screen.queryByAltText("Attachment preview")).toBeNull();
      expect(photo.upload).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("SpacePostComposer — attachLatest", () => {
  it("attaches the newest session, and the post carries it", async () => {
    renderComposer({ sessions: [RUN, WORKOUT], attachLatest: true });

    expect(
      screen.getByRole("button", { name: "Remove attached session" })
    ).toBeInTheDocument();
    expect(screen.getByText("10.0 km run")).toBeInTheDocument();

    expect(await postAndRead()).toMatchObject({
      spaceId: "womens-running",
      body: "Morning loop.",
      activity: { type: "run", distance: 10000, duration: 3521 },
    });
  });

  function latest(sessions: RecentSession[]) {
    return (
      <SpacePostComposer
        spaceId="womens-running"
        open
        onOpenChange={() => {}}
        sessions={sessions}
        attachLatest
      />
    );
  }

  it("keeps the run the writer saw when a newer lift syncs mid-draft", async () => {
    const { rerender } = render(latest([RUN]));
    type("Canal loop");
    rerender(latest([WORKOUT, RUN]));
    expect(screen.getByText("10.0 km run")).toBeVisible();
    expect(screen.queryByText("Bench Press")).toBeNull();
    post();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({
      body: "Canal loop",
      activity: { type: "run", distance: 10000 },
    });
  });

  it("asks before posting if a chosen session disappears, and keeps the words", async () => {
    const { rerender } = render(latest([RUN, WORKOUT]));
    type("My run");
    rerender(latest([WORKOUT]));
    expect(
      screen.getByRole("button", { name: "Post to Women's Running" })
    ).toBeDisabled();
    expect(screen.getByText(/no longer in your recent sessions/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove attached session" })
    );
    expect(screen.getByLabelText("Post body")).toHaveValue("My run");
    post();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).not.toHaveProperty("activity");
  });

  it("stays removed once the user removes it", () => {
    renderComposer({ sessions: [RUN, WORKOUT], attachLatest: true });
    fireEvent.click(
      screen.getByRole("button", { name: "Remove attached session" })
    );
    expect(
      screen.queryByRole("button", { name: "Remove attached session" })
    ).toBeNull();
    // The picker lists both sessions to choose from instead.
    expect(screen.getByText("10.0 km run")).toBeInTheDocument();
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
  });

  it("a session the user picks replaces the latest", () => {
    renderComposer({ sessions: [RUN, WORKOUT], attachLatest: true });
    fireEvent.click(
      screen.getByRole("button", { name: "Remove attached session" })
    );
    fireEvent.click(screen.getByText("Bench Press"));
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(screen.queryByText("10.0 km run")).toBeNull();
  });

  it("includes the lead drawing when the workout's artwork is released", async () => {
    renderComposer({ sessions: [WORKOUT], attachLatest: true });
    const { activity } = (await postAndRead()) as {
      activity: Record<string, unknown>;
    };
    expect(activity.type).toBe("workout");
    expect(activity.leadExerciseId).toBe("bench-press");
  });

  it("attaches nothing when opened as a plain post", () => {
    renderComposer({ sessions: [RUN, WORKOUT] });
    expect(
      screen.queryByRole("button", { name: "Remove attached session" })
    ).toBeNull();
  });

  it("attaches the latest when the sessions arrive after the sheet opens", () => {
    const { rerender } = renderComposer({ sessions: [], attachLatest: true });
    expect(screen.queryByText("Attach a session")).toBeNull();
    rerender(
      <SpacePostComposer
        spaceId="womens-running"
        open
        onOpenChange={() => {}}
        onPosted={() => {}}
        sessions={[RUN]}
        attachLatest
      />
    );
    expect(
      screen.getByRole("button", { name: "Remove attached session" })
    ).toBeInTheDocument();
  });
});

describe("SpacePostComposer — a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("holds Post and says why", () => {
    restriction.isRestricted = true;
    renderComposer({ sessions: [] });
    fireEvent.change(screen.getByLabelText("Post body"), {
      target: { value: "Long run done." },
    });
    expect(screen.getByText("Your account is restricted")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Post to Women's Running" })
    ).toBeDisabled();
  });
});

describe("SpacePostComposer — a photo the screening refuses (Ship1)", () => {
  it("says why and posts nothing", async () => {
    photo.upload.mockRejectedValueOnce(new PhotoRefusedError());
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:photo" });
    renderComposer({ sessions: [] });
    // The sheet renders in a portal, outside the render container.
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: {
        files: [new File(["jpeg"], "gym.jpg", { type: "image/jpeg" })],
      },
    });
    fireEvent.change(screen.getByLabelText("Post body"), {
      target: { value: "Leg day." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Post to Women's Running" })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(PHOTO_REFUSED_MESSAGE)
    );
    expect(sent()).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("posts nothing, and says nothing, if someone else signs in while the photo goes up", async () => {
    photo.upload.mockImplementationOnce(async () => {
      auth.currentUser = { uid: "next-person" };
      return "https://example.com/space-photos/viewer/1.jpg";
    });
    const onPosted = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:photo" });
    renderComposer({ sessions: [], onPosted });
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: {
        files: [new File(["jpeg"], "gym.jpg", { type: "image/jpeg" })],
      },
    });
    type("Leg day.");
    post();
    await waitFor(() => expect(photo.upload).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Post to Women's Running" })
      ).toBeEnabled()
    );
    expect(sent()).toEqual([]);
    expect(onPosted).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

/* The word filter as a session that has used it holds it: loaded, so the
   sheet draws on its first render (useWordFilter covers the wait). */
beforeAll(async () => {
  await loadWordFilter();
});
