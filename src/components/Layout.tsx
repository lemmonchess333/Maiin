import {
  useLocation,
  useNavigationType,
  useOutlet,
  UNSAFE_LocationContext,
} from "react-router-dom";
import BottomNavigation from "@/components/BottomNavigation";
import ActiveSessionMiniBar from "@/components/ActiveSessionMiniBar";
import SyncLine from "@/components/SyncLine";
import { cn } from "@/lib/utils";
import {
  FoodTabIcon,
  HomeTabIcon,
  ProgressTabIcon,
  SocialTabIcon,
  TrainTabIcon,
  type TabIcon,
} from "@/components/icons/TabIcons";
import { useNotifications } from "@/hooks/useNotifications";
import { useOnScreenKeyboard } from "@/hooks/useOnScreenKeyboard";
import { useNativeTabBar } from "@/hooks/useNativeTabBar";
import { layoutKey } from "@/lib/sessionPages";
import { ANALYTICS_PAGES } from "@/components/analytics/analyticsPages";
import { useUid } from "@/lib/auth";
import { useSwipeNavigation } from "@/hooks/useSwipeNavigation";
import { useEdgeSwipeBack } from "@/hooks/useEdgeSwipeBack";
import { useDesktopNavShortcuts } from "@/hooks/useDesktopNavShortcuts";
import { useTabScrollRestore } from "@/hooks/useTabScrollRestore";
import {
  Activity,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ContextType,
  type ReactNode,
} from "react";
import RoutePlaceholder from "@/components/RoutePlaceholder";
import { leaveAsShown, notePlayed, settleArrivals } from "@/lib/keptTabMotion";
import { lazyRetry } from "@/lib/lazyRetry";

/** The iPhone's own tab bar: loaded only where it is drawn. */
const NativeTabBar = lazyRetry(() => import("@/components/NativeTabBar"));
import { completeTabSwitch } from "@/lib/perfTelemetry";
import { warmTabs } from "@/lib/preloadTab";

/** Mounted inside `<Suspense>` beside `<Outlet />`, so its effect runs only
 *  after any lazy tab chunk resolves and the destination page commits. */
function TabPaintBeacon({ pathname }: { pathname: string }) {
  useEffect(() => completeTabSwitch(pathname), [pathname]);
  // The first page is drawn, so the other tabs' code can start to come.
  useEffect(() => warmTabs(tabs.map((tab) => tab.to)), []);
  return null;
}

const tabs: { to: string; icon: TabIcon; label: string }[] = [
  { to: "/", icon: HomeTabIcon, label: "Home" },
  { to: "/program", icon: TrainTabIcon, label: "Train" },
  { to: "/food", icon: FoodTabIcon, label: "Food" },
  { to: "/social", icon: SocialTabIcon, label: "Social" },
  { to: "/history", icon: ProgressTabIcon, label: "Progress" },
];

const PRIMARY_TAB_KEYS: ReadonlySet<string> = new Set(tabs.map((t) => t.to));

interface KeptTab {
  key: string;
  pathname: string;
  locationSig: string;
  element: ReactNode;
  locationCtx: ContextType<typeof UNSAFE_LocationContext>;
}

export default function Layout() {
  const location = useLocation();
  const outlet = useOutlet();
  const locationCtx = useContext(UNSAFE_LocationContext);
  // No tab bar under the live run, and none under the Pro offer: the
  // offer is a decision screen with its own exits (Continue with Free /
  // Not now / the close X), and five more ways to leave beneath it were
  // five ways to leave without deciding — while the fixed bar sat over
  // the legal links on a short phone. Its bottom padding goes with it.
  // Pushed 2-deep detail and sub-settings screens own their own back bar
  // and belong to no root tab on mobile, so hide the floating mobile capsule
  // (desktop keeps its left sidebar) and zero --tab-bar-height so sticky
  // bottom bars dock flush above the home indicator.
  const isPushedDetailRoute =
    location.pathname.startsWith("/settings/") ||
    location.pathname.startsWith("/workout/") ||
    location.pathname.startsWith("/run/") ||
    location.pathname === "/program/plan" ||
    location.pathname.startsWith("/history/exercise/") ||
    location.pathname.startsWith("/program/exercise/") ||
    location.pathname === "/history/sessions" ||
    location.pathname === "/history/routes" ||
    location.pathname.startsWith("/segment/");
  const hideNav =
    location.pathname === "/run" || location.pathname === "/upgrade";
  /* No tab bar while the phone's keyboard is up either: it rode on the
     keyboard over the field being typed in (owner's recording, 23
     November 2026). The page keeps its padding, so nothing jumps, and
     the bars docked above the tab bar drop onto the keyboard
     (`--tab-bar-height`, index.css). */
  const keyboardUp = useOnScreenKeyboard();
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (keyboardUp) root.dataset.keyboardUp = "";
    else delete root.dataset.keyboardUp;
    return () => {
      delete root.dataset.keyboardUp;
    };
  }, [keyboardUp]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (isPushedDetailRoute) root.dataset.mobileNavHidden = "";
    else delete root.dataset.mobileNavHidden;
    return () => {
      delete root.dataset.mobileNavHidden;
    };
  }, [isPushedDetailRoute]);
  /* The Social tab's dot is the notification tray's unread (App1 Q34):
     someone did something for you. It is the same count Social's bell
     shows, and opening the tray there clears both. */
  const { unreadCount: unreadActivity } = useNotifications();
  const tabBar = useNativeTabBar(tabs);
  const tabFrom = (location.state as { from?: string } | null)?.from ?? null;
  const uid = useUid();

  const currentKey = layoutKey(location.pathname);
  const isPrimaryTab = PRIMARY_TAB_KEYS.has(currentKey);
  const locationSig = `${location.key}:${location.pathname}:${location.search}:${location.hash}`;
  const [keptTabs, setKeptTabs] = useState<{
    uid: string | null;
    tabs: KeptTab[];
  }>(() => ({
    uid,
    tabs:
      isPrimaryTab && outlet
        ? [
            {
              key: currentKey,
              pathname: location.pathname,
              locationSig,
              element: outlet,
              locationCtx,
            },
          ]
        : [],
  }));

  // Adjust kept-alive tabs during render: reset immediately on uid change
  // so account A's cached tabs never render under account B, and record or
  // refresh each primary tab whenever its location changes.
  if (keptTabs.uid !== uid) {
    setKeptTabs({
      uid,
      tabs:
        isPrimaryTab && outlet
          ? [
              {
                key: currentKey,
                pathname: location.pathname,
                locationSig,
                element: outlet,
                locationCtx,
              },
            ]
          : [],
    });
  } else if (isPrimaryTab && outlet) {
    const idx = keptTabs.tabs.findIndex((t) => t.key === currentKey);
    if (idx === -1) {
      setKeptTabs({
        uid,
        tabs: [
          ...keptTabs.tabs,
          {
            key: currentKey,
            pathname: location.pathname,
            locationSig,
            element: outlet,
            locationCtx,
          },
        ],
      });
    } else if (keptTabs.tabs[idx].locationSig !== locationSig) {
      const next = [...keptTabs.tabs];
      next[idx] = {
        key: currentKey,
        pathname: location.pathname,
        locationSig,
        element: outlet,
        locationCtx,
      };
      setKeptTabs({ uid, tabs: next });
    }
  }
  const visibleKeptTabs = keptTabs.uid === uid ? keptTabs.tabs : [];

  /* A kept tab comes back as it was left, with no entrance played a second
     time (`keptTabMotion`). */
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!isPrimaryTab) return;
    const main = mainRef.current;
    const shown = () =>
      main?.querySelector(`[data-keep-alive-tab="${currentKey}"]`);
    const tab = shown();
    if (tab) settleArrivals(tab);
    return () => {
      const left = shown();
      if (left) leaveAsShown(left);
    };
  }, [isPrimaryTab, currentKey, uid]);

  // Swipe-between-tabs. Active only on the tab roots (the hook no-ops on
  // sub-pages); conflict avoidance lives in the hook + the data-no-page-swipe
  // / data-swipe-card opt-outs on horizontal-gesture owners.
  const tabRoutes = tabs.map((t) => t.to);
  const { onTouchStart: onSwipeStart, onTouchEnd: onSwipeEnd } =
    useSwipeNavigation(tabRoutes, location.pathname);
  const { onTouchStart: onEdgeBackStart, onTouchEnd: onEdgeBackEnd } =
    useEdgeSwipeBack({ pathname: location.pathname, rootRoutes: tabRoutes });
  useDesktopNavShortcuts(tabRoutes, location.pathname, !hideNav);
  const navigationType = useNavigationType();
  // Progress opens its four pages under the same pathname. Each needs its
  // own offset, while changing just the period stays on the current page.
  const view =
    location.pathname === "/history"
      ? new URLSearchParams(location.search).get("view")
      : null;
  const scrollKey =
    view && Object.hasOwn(ANALYTICS_PAGES, view)
      ? `/history?view=${view}`
      : location.pathname;
  useTabScrollRestore(uid, scrollKey, tabRoutes, navigationType);

  // PWA Safeguard 2: Fix iOS 17+ position:fixed drift after backgrounding
  useEffect(() => {
    const fixDrift = () => {
      const bar = document.querySelector("nav[data-tab-bar]");
      if (bar) {
        const rect = bar.getBoundingClientRect();
        if (rect.bottom > window.innerHeight + 2) {
          (bar as HTMLElement).style.bottom = "0px";
        }
      }
    };
    window.addEventListener("resize", fixDrift);
    document.addEventListener("visibilitychange", fixDrift);
    return () => {
      window.removeEventListener("resize", fixDrift);
      document.removeEventListener("visibilitychange", fixDrift);
    };
  }, []);

  return (
    <div
      /* The sides clear the iPhone Duo's status-bar column (0 on a
         portrait iPhone), as classes so the desktop's rail keeps its
         `lg:pl-56`. */
      className={cn(
        "min-h-screen transition-colors pl-[var(--safe-left)] pr-[var(--safe-right)]",
        !hideNav && "lg:pl-56"
      )}
      style={{
        paddingTop: "var(--safe-top)",
        paddingBottom: hideNav
          ? "var(--safe-bottom)"
          : "var(--page-bottom-pad)",
      }}
    >
      {/* Top safe-area occluder — hides scrolling content under the iOS status bar.
          Uses the shared `.ds-safe-top-occluder` class (translucent
          background + backdrop-blur) so the page flows continuously
          through the safe area rather than getting cut by a 95%-opaque
          flat strip. Mirrors the role of the bottom
          nav at the bottom of the screen. */}
      <div
        aria-hidden="true"
        /* z-40, deliberately ABOVE the page-chrome tier (sticky bars like
           FoodDateBar + the bottom nav sit at z-30): at an equal z-30 the
           later-DOM sticky bars painted OVER the occluder while transiting
           the status-bar zone on scroll. Stays BELOW sheets/drawers (z-50),
           which must cover the full screen including the safe area. */
        className="fixed top-0 left-0 right-0 z-40 ds-safe-top-occluder"
        style={{ height: "calc(var(--safe-top) + 12px)" }}
      />
      {/* Sprint 5: removed the React-rendered skip link from this
          component. The canonical skip link lives in index.html (line
          99) — it loads before React hydration so a keyboard user
          hitting Tab during page load gets it immediately, and it
          targets the same #main-content anchor this Layout renders.
          Pre-Sprint-5 both rendered, producing two consecutive focus
          stops with slightly different text ('Skip to main content'
          vs 'Skip to content') for the same destination. */}

      {/* What is not in the account yet, or no connection. */}
      <SyncLine uid={uid} />

      {/* Keep warm tabs in place. The side gutter is px, as iOS keeps its
          layout margins: in rem it doubled at the largest text sizes and
          took the room words needed. A page drawn in two panes
          (ui/TwoPanes) widens the column where there is room for them,
          the iPhone Duo's inner display open on its side (§14aa). */}
      <main
        ref={mainRef}
        id="main-content"
        className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto px-[16px] py-6 sm:py-7 lg:pb-10 split:has-[[data-two-panes]]:max-w-[60rem]"
        onAnimationEnd={notePlayed}
        onTouchStart={(e) => {
          onSwipeStart(e);
          onEdgeBackStart(e);
        }}
        onTouchEnd={(e) => {
          onSwipeEnd(e);
          onEdgeBackEnd(e);
        }}
      >
        {/* Primary tabs stay mounted inside React 19.2 <Activity> so returning
            to Home, Train, Food, Social or Progress keeps its DOM, scroll height
            and local UI state without flashing placeholders, while hidden tabs
            clean up effects and freeze their Router location context so offscreen
            pages never react to another tab's query params. Switching accounts
            resets the cache immediately during render. Non-primary drill-in
            routes still mount fresh per pathname key. */}
        {visibleKeptTabs.map((entry) => {
          const isActive = isPrimaryTab && entry.key === currentKey;
          return (
            <Activity
              key={`${keptTabs.uid ?? "anon"}:${entry.key}`}
              mode={isActive ? "visible" : "hidden"}
            >
              <UNSAFE_LocationContext.Provider
                value={isActive ? locationCtx : entry.locationCtx}
              >
                <Suspense
                  fallback={<RoutePlaceholder pathname={entry.pathname} />}
                >
                  <div data-keep-alive-tab={entry.key}>
                    {isActive ? outlet : entry.element}
                  </div>
                  {isActive && <TabPaintBeacon pathname={location.pathname} />}
                </Suspense>
              </UNSAFE_LocationContext.Provider>
            </Activity>
          );
        })}
        {!isPrimaryTab && (
          <div key={currentKey}>
            <Suspense
              fallback={<RoutePlaceholder pathname={location.pathname} />}
            >
              {outlet}
              <TabPaintBeacon pathname={location.pathname} />
            </Suspense>
          </div>
        )}
      </main>

      {/* Global active-session mini-bar + Bottom tab bar: the web's, or
          on iPhone the system's own (NativeTabBar), with the web's as the
          fallback when that cannot be set up. */}
      {!hideNav && !keyboardUp && (
        <>
          <ActiveSessionMiniBar uid={uid} pathname={location.pathname} />
          {tabBar === "web" && (
            <BottomNavigation
              tabs={tabs}
              pathname={location.pathname}
              search={location.search}
              from={tabFrom}
              socialNewActivity={unreadActivity > 0}
              mobileHidden={isPushedDetailRoute}
            />
          )}
        </>
      )}
      {tabBar === "native" && (
        <Suspense fallback={null}>
          <NativeTabBar
            tabs={tabs}
            pathname={location.pathname}
            search={location.search}
            from={tabFrom}
            socialNewActivity={unreadActivity > 0}
            hidden={hideNav || keyboardUp || isPushedDetailRoute}
          />
        </Suspense>
      )}
    </div>
  );
}
