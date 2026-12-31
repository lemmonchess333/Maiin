import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { lazy, Suspense, useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  Link,
  MemoryRouter,
  Routes,
  Route,
  useNavigate,
} from "react-router-dom";
import Layout from "../Layout";
import { preloadTab } from "@/lib/preloadTab";

/* Layout pulls in several side-effecting hooks; stub them so the test
 * isolates the bottom-nav retap behaviour. */
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: true, wasOffline: false }),
}));
/* The tray's reader, as the Social tab's dot reads it: `unread` is what
   the tray holds unread, and `markAllSeen` is what opening it calls. */
const tray = vi.hoisted(() => ({ unread: 0, markAllSeen: vi.fn() }));
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({
    unreadCount: tray.unread,
    markAllSeen: tray.markAllSeen,
  }),
}));
vi.mock("@/lib/offlineQueue", () => ({
  unsyncedCounts: () => ({ waiting: 0, failed: 0, refused: 0 }),
  subscribeQueuedWrites: () => () => {},
}));
// The pending-sync badge counts THIS account's queued work (uid-scoped).
/* The route's placeholder reads the profile for its shape
   (`RoutePlaceholder`); this account has none to read. */
const authState = vi.hoisted(() => ({ uid: "u-test" as string | null }));
vi.mock("@/lib/auth", () => ({
  useUid: () => authState.uid,
  useAuth: () => ({ profile: null }),
  useProfileSelector: <T,>(select: (profile: null) => T) => select(null),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/preloadTab", () => ({
  preloadTab: vi.fn(),
  warmTabs: vi.fn(),
}));
/* reduced-motion ON keeps framer-motion deterministic under jsdom */
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
/* Whether the phone's keyboard is up (`useOnScreenKeyboard`, tested on its
   own); down unless a test puts it up. */
const keyboard = vi.hoisted(() => ({ up: false }));
vi.mock("@/hooks/useOnScreenKeyboard", () => ({
  useOnScreenKeyboard: () => keyboard.up,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<div>home</div>} />
          <Route path="/program" element={<div>program</div>} />
          <Route path="/food" element={<div>food</div>} />
          <Route path="/social" element={<div>social</div>} />
          <Route path="/history" element={<div>history</div>} />
          <Route path="/user/:uid" element={<div>profile</div>} />
          <Route path="/league" element={<div>league</div>} />
          <Route path="/space/:spaceId" element={<div>space</div>} />
          <Route
            path="/space/:spaceId/post/:postId"
            element={<div>space post</div>}
          />
          <Route path="/settings" element={<div>settings</div>} />
          <Route path="/upgrade" element={<div>offer</div>} />
          <Route path="/run" element={<div>run</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("Layout bottom-nav retap", () => {
  let scrollSpy: ReturnType<typeof vi.fn>;
  let dispatchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    scrollSpy = vi.fn();
    // jsdom doesn't implement scrollTo
    window.scrollTo = scrollSpy as unknown as typeof window.scrollTo;
    dispatchSpy = vi.spyOn(window, "dispatchEvent");
  });

  afterEach(() => {
    vi.clearAllMocks();
    dispatchSpy.mockRestore();
  });

  it("scrolls to top when the already-active tab is tapped (non-Social)", () => {
    renderAt("/food");
    fireEvent.click(screen.getByLabelText("Food"));
    expect(scrollSpy).toHaveBeenCalled();
    expect(scrollSpy).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    // Soc5: the feed-refresh event must NOT fire for non-Social tabs
    const retapFired = dispatchSpy.mock.calls.some(
      ([e]: [Event]) =>
        e instanceof CustomEvent && e.type === "tropos:social-tab-retap"
    );
    expect(retapFired).toBe(false);
  });

  it("scrolls to top AND fires the refresh event when active Social tab is tapped", () => {
    renderAt("/social");
    fireEvent.click(screen.getByLabelText("Social"));
    expect(scrollSpy).toHaveBeenCalled();
    const retapFired = dispatchSpy.mock.calls.some(
      ([e]: [Event]) =>
        e instanceof CustomEvent && e.type === "tropos:social-tab-retap"
    );
    expect(retapFired).toBe(true);
  });

  it("does not scroll when tapping a tab that is not the active one", () => {
    renderAt("/food");
    fireEvent.click(screen.getByLabelText("Home"));
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("announces Social as current on a profile reached from Social", () => {
    renderAt("/user/preview");
    expect(screen.getByRole("link", { name: "Social" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(
      screen
        .getAllByRole("link")
        .filter((link) => link.getAttribute("aria-current") === "page")
    ).toHaveLength(1);
  });

  it("keeps all destinations available without a false active tab in settings", () => {
    renderAt("/settings");
    expect(screen.getAllByRole("link")).toHaveLength(5);
    for (const link of screen.getAllByRole("link")) {
      expect(link).not.toHaveAttribute("aria-current");
    }
  });

  it.each([
    "/league",
    "/space/london-marathon",
    "/space/london-marathon/post/post-123",
  ])(
    "keeps Social selected on %s and returns to its main page on tap",
    (path) => {
      renderAt(path);
      expect(screen.getByRole("link", { name: "Social" })).toHaveAttribute(
        "aria-current",
        "page"
      );
      expect(
        screen
          .getAllByRole("link")
          .filter((link) => link.getAttribute("aria-current") === "page")
      ).toHaveLength(1);

      fireEvent.click(screen.getByRole("link", { name: "Social" }));
      expect(screen.getByText("social")).toBeInTheDocument();
      // A selected child route is still navigation, not a root-tab retap.
      expect(scrollSpy).not.toHaveBeenCalled();
      expect(
        dispatchSpy.mock.calls.some(
          ([event]: [Event]) =>
            event instanceof CustomEvent &&
            event.type === "tropos:social-tab-retap"
        )
      ).toBe(false);

      fireEvent.click(screen.getByRole("link", { name: "Food" }));
      expect(screen.getByRole("link", { name: "Food" })).toHaveAttribute(
        "aria-current",
        "page"
      );
      expect(screen.getByRole("link", { name: "Social" })).not.toHaveAttribute(
        "aria-current"
      );
    }
  );

  it("waits for a destination to be touched or focused before preloading it", () => {
    renderAt("/");
    expect(preloadTab).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole("link", { name: "Home" }));
    expect(preloadTab).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole("link", { name: "Food" }), {
      pointerType: "touch",
    });
    expect(preloadTab).toHaveBeenCalledExactlyOnceWith("/food");
    expect(screen.getByText("home")).toBeInTheDocument();
    fireEvent.focus(screen.getByRole("link", { name: "Train" }));
    expect(preloadTab).toHaveBeenLastCalledWith("/program");
  });

  it("keeps navigation available while a tab's code is loading", () => {
    const PendingPage = lazy(
      () => new Promise<{ default: () => null }>(() => {})
    );
    render(
      <MemoryRouter initialEntries={["/program"]}>
        <Suspense fallback={<div>Whole app loading</div>}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/program" element={<PendingPage />} />
              <Route path="/" element={<div>home</div>} />
            </Route>
          </Routes>
        </Suspense>
      </MemoryRouter>
    );
    expect(screen.queryByText("Whole app loading")).toBeNull();
    expect(
      screen.getByRole("navigation", { name: "Main navigation" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByText("home")).toBeInTheDocument();
  });
});

describe("Layout — where the tab bar is not", () => {
  it("renders no tab bar under the Pro offer or the live run, and keeps it everywhere else", () => {
    const nav = () =>
      screen.queryByRole("navigation", { name: /main navigation/i });
    const { unmount } = renderAt("/upgrade");
    expect(screen.getByText("offer")).toBeInTheDocument();
    expect(nav()).toBeNull();
    unmount();

    const run = renderAt("/run");
    expect(nav()).toBeNull();
    run.unmount();

    renderAt("/settings");
    expect(nav()).toBeInTheDocument();
    expect(nav()).not.toHaveAttribute("data-mobile-hidden");
    expect(
      document.documentElement.hasAttribute("data-mobile-nav-hidden")
    ).toBe(false);
  });

  it("hides the mobile floating tab bar on pushed 2-deep routes while keeping desktop sidebar", () => {
    const view = render(
      <MemoryRouter initialEntries={["/settings/lift-plan"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/settings/:slug" element={<div>sub-settings</div>} />
            <Route path="/workout/:id" element={<div>workout</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    const nav = screen.getByRole("navigation", { name: /main navigation/i });
    expect(nav).toHaveAttribute("data-mobile-hidden", "true");
    expect(nav).toHaveClass("hidden", "lg:block");
    expect(
      document.documentElement.hasAttribute("data-mobile-nav-hidden")
    ).toBe(true);
    view.unmount();
    expect(
      document.documentElement.hasAttribute("data-mobile-nav-hidden")
    ).toBe(false);

    const exView = render(
      <MemoryRouter initialEntries={["/program/exercise/Bench%20Press"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/program/exercise/:name" element={<div>ex</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(
      screen.getByRole("navigation", { name: /main navigation/i })
    ).toHaveAttribute("data-mobile-hidden", "true");
    exView.unmount();
  });

  it("takes the tab bar away while the phone's keyboard is up, and puts it back", () => {
    // The bar rode on the iPhone keyboard over the max heart rate field
    // (owner's recording, 23 November 2026).
    keyboard.up = true;
    const nav = () =>
      screen.queryByRole("navigation", { name: /main navigation/i });
    const { unmount } = renderAt("/settings");
    expect(nav()).toBeNull();
    expect(document.documentElement.hasAttribute("data-keyboard-up")).toBe(
      true
    );
    unmount();
    keyboard.up = false;
    renderAt("/settings");
    expect(nav()).toBeInTheDocument();
    expect(document.documentElement.hasAttribute("data-keyboard-up")).toBe(
      false
    );
  });
});

describe("Layout — the Social tab's dot (App1 Q34)", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    tray.unread = 0;
    vi.clearAllMocks();
  });

  it("shows when the tray holds something unread, and says so", () => {
    tray.unread = 3;
    renderAt("/");
    const social = screen.getByRole("link", { name: "Social, new activity" });
    expect(social.querySelector("[data-new-activity]")).not.toBeNull();
  });

  it("is not there when the tray has nothing new", () => {
    renderAt("/");
    const social = screen.getByRole("link", { name: "Social" });
    expect(social.querySelector("[data-new-activity]")).toBeNull();
  });

  it("stays after the tab is tapped: only opening the tray clears it", () => {
    tray.unread = 1;
    renderAt("/");
    fireEvent.click(screen.getByRole("link", { name: "Social, new activity" }));
    expect(screen.getByText("social")).toBeInTheDocument();
    expect(tray.markAllSeen).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Social, new activity" })
    ).toBeInTheDocument();
  });
});

describe("Layout — primary tab keep-alive", () => {
  beforeEach(() => {
    authState.uid = "u-test";
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    authState.uid = "u-test";
    vi.clearAllMocks();
  });

  function StatefulHome() {
    const [count, setCount] = useState(0);
    return (
      <button type="button" onClick={() => setCount((c) => c + 1)}>
        Home count: {count}
      </button>
    );
  }

  it("keeps the overview position separate from a Progress page and its range", () => {
    function Progress() {
      const navigate = useNavigate();
      return (
        <>
          <Link to="/history?view=body">Body page</Link>
          <Link to="/history?view=body&range=1W" replace>
            Change period
          </Link>
          <button onClick={() => navigate(-1)}>Back to overview</button>
        </>
      );
    }
    authState.uid = "progress-position";
    vi.stubGlobal("scrollY", 0);
    try {
      render(
        <MemoryRouter initialEntries={["/history"]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/history" element={<Progress />} />
            </Route>
          </Routes>
        </MemoryRouter>
      );
      vi.stubGlobal("scrollY", 750);
      fireEvent.scroll(window);
      fireEvent.click(screen.getByText("Body page"));
      expect(window.scrollTo).toHaveBeenLastCalledWith({
        top: 0,
        behavior: "instant",
      });
      vi.stubGlobal("scrollY", 285);
      fireEvent.scroll(window);
      vi.mocked(window.scrollTo).mockClear();
      fireEvent.click(screen.getByText("Change period"));
      expect(window.scrollTo).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText("Back to overview"));
      expect(window.scrollTo).toHaveBeenLastCalledWith({
        top: 750,
        behavior: "instant",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves primary tab state when switching tabs and returning", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<StatefulHome />} />
            <Route path="/food" element={<div>food tab</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Home count: 0" }));
    expect(
      screen.getByRole("button", { name: "Home count: 1" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Food" }));
    expect(screen.getByText("food tab")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(
      screen.getByRole("button", { name: "Home count: 1" })
    ).toBeInTheDocument();
  });

  it("drops kept-alive primary tabs immediately when the signed-in uid changes", () => {
    const tree = () => (
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<StatefulHome />} />
            <Route path="/food" element={<div>food tab</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    const { rerender } = render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Home count: 0" }));
    expect(
      screen.getByRole("button", { name: "Home count: 1" })
    ).toBeInTheDocument();

    authState.uid = "u-other";
    rerender(tree());
    expect(
      screen.getByRole("button", { name: "Home count: 0" })
    ).toBeInTheDocument();
  });
});
