import {
  useLocation,
  useNavigationType,
  useOutlet,
  UNSAFE_LocationContext,
} from "react-router-dom";
import BottomNavigation from "@/components/BottomNavigation";
import ActiveSessionMiniBar from "@/components/ActiveSessionMiniBar";
import { cn } from "@/lib/utils";
import { WifiOff, Check, CloudUpload } from "lucide-react";
import {
  FoodTabIcon,
  HomeTabIcon,
  ProgressTabIcon,
  SocialTabIcon,
  TrainTabIcon,
  type TabIcon,
} from "@/components/icons/TabIcons";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useNotifications } from "@/hooks/useNotifications";
import { useOnScreenKeyboard } from "@/hooks/useOnScreenKeyboard";
import { useNativeTabBar } from "@/hooks/useNativeTabBar";
import {
  getQueueLength,
  getFailedWorkoutCompletionCount,
  getFailedRunSaveCount,
  getFailedMealSaveCount,
  getRefusedSaveCount,
  subscribeQueuedWrites,
  flushQueue,
  discardRefusedSaves,
} from "@/lib/offlineQueue";
import { db } from "@/lib/firebase";
import Button from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/lib/toast";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { haptic } from "@/lib/haptic";
import {
  outboxLength,
  subscribeCommandOutbox,
} from "@/features/program/commandOutbox";
import { layoutKey } from "@/lib/sessionPages";
import { useUid } from "@/lib/auth";
import { m, AnimatePresence } from "framer-motion";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useSwipeNavigation } from "@/hooks/useSwipeNavigation";
import { useEdgeSwipeBack } from "@/hooks/useEdgeSwipeBack";
import { useDesktopNavShortcuts } from "@/hooks/useDesktopNavShortcuts";
import { useTabScrollRestore } from "@/hooks/useTabScrollRestore";
import {
  Activity,
  Suspense,
  useContext,
  useEffect,
  useSyncExternalStore,
  useCallback,
  useState,
  type ContextType,
  type ReactNode,
} from "react";
import RoutePlaceholder from "@/components/RoutePlaceholder";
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

/** Queue state describes local persistence, not network connectivity. */
function useQueuedChanges(uid: string | null) {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!uid) return () => {};
      // Both Firestore queue writes and programme command outbox writes publish
      // immediately via in-tab pub/sub and cross-tab storage events.
      const unsubscribeWrites = subscribeQueuedWrites(cb);
      const unsubscribeOutbox = subscribeCommandOutbox(cb);
      window.addEventListener("storage", cb);
      return () => {
        unsubscribeWrites();
        unsubscribeOutbox();
        window.removeEventListener("storage", cb);
      };
    },
    [uid]
  );
  const getSnapshot = useCallback(
    // A stable primitive snapshot avoids allocating a new object on each
    // external-store read. Both queues and failures belong to THIS account.
    () =>
      uid
        ? `${getQueueLength(uid) + outboxLength(uid)}:${getFailedWorkoutCompletionCount(uid)}:${getFailedRunSaveCount(uid)}:${getFailedMealSaveCount(uid)}:${getRefusedSaveCount(uid)}`
        : "0:0:0:0:0",
    [uid]
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  const [count, failedWorkouts, failedRuns, failedMeals, refused] = snapshot
    .split(":")
    .map(Number);
  return { count, failedWorkouts, failedRuns, failedMeals, refused };
}

/** How long an online change waits on this phone before the banner says
 *  so. A meal deleted online goes through the durable queue and syncs in
 *  well under a second, and saying so flashed the banner for half a
 *  second each time (owner's recording, 29 November 2026). Two seconds
 *  is a Tropos heuristic: past the one second people notice as a wait,
 *  so a change that has not synced by then is worth naming. */
const SYNC_LINE_HOLD_MS = 2000;

/**
 * Whether the "waiting to sync" banner is due while changes are queued.
 * It is due at once when there is something to act on or the phone is
 * offline (`showNow`), and otherwise once the changes have waited
 * `SYNC_LINE_HOLD_MS`. Once shown it stays until the queue empties, so
 * coming back online never hides it for the length of the hold.
 *
 * React's adjust-state-while-rendering pattern for the latch and the
 * reset, as in `useArrivedAfterLoading`; only the hold's timer sets state
 * from an effect.
 */
function useSyncLineDue(pending: boolean, showNow: boolean): boolean {
  const [due, setDue] = useState(false);
  if (!pending && due) setDue(false);
  if (pending && showNow && !due) setDue(true);
  useEffect(() => {
    if (!pending || due) return;
    const id = window.setTimeout(() => setDue(true), SYNC_LINE_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [pending, due]);
  return pending && (due || showNow);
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
  useEffect(() => {
    const root = document.documentElement;
    if (keyboardUp) root.dataset.keyboardUp = "";
    else delete root.dataset.keyboardUp;
    return () => {
      delete root.dataset.keyboardUp;
    };
  }, [keyboardUp]);
  useEffect(() => {
    const root = document.documentElement;
    if (isPushedDetailRoute) root.dataset.mobileNavHidden = "";
    else delete root.dataset.mobileNavHidden;
    return () => {
      delete root.dataset.mobileNavHidden;
    };
  }, [isPushedDetailRoute]);
  const { isOnline, wasOffline } = useOnlineStatus();
  /* The Social tab's dot is the notification tray's unread (App1 Q34):
     someone did something for you. It is the same count Social's bell
     shows, and opening the tray there clears both. */
  const { unreadCount: unreadActivity } = useNotifications();
  const tabBar = useNativeTabBar(tabs);
  const tabFrom = (location.state as { from?: string } | null)?.from ?? null;
  const prefersReducedMotion = useReducedMotion();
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

  const {
    count: queueCount,
    failedWorkouts,
    failedRuns,
    failedMeals,
    refused,
  } = useQueuedChanges(uid);
  const [retryingUid, setRetryingUid] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const failedCount = failedWorkouts + failedRuns + failedMeals;
  const failedNoun = failedMeals
    ? failedWorkouts || failedRuns
      ? "change"
      : "meal"
    : failedRuns
      ? failedWorkouts
        ? "session"
        : "run"
      : "workout";
  const syncLineDue = useSyncLineDue(
    queueCount > 0,
    !isOnline || failedCount > 0 || refused > 0
  );
  const waitingCount = Math.max(0, queueCount - failedCount);
  const pendingText =
    failedCount > 0
      ? `${failedCount} ${failedNoun}${failedCount === 1 ? " needs" : "s need"} attention · saved on this phone${waitingCount > 0 ? `. ${waitingCount} other change${waitingCount === 1 ? "" : "s"} waiting to sync` : ""}`
      : `${queueCount} change${queueCount === 1 ? "" : "s"} saved on this phone · waiting to sync`;

  async function retryChanges() {
    if (!uid) return;
    const owner = uid;
    haptic();
    setRetryingUid(owner);
    try {
      await flushQueue(db, owner);
      if (outboxLength(owner) > 0) {
        const { flushProgramCommands } =
          await import("@/features/program/programCommandClient");
        await flushProgramCommands(owner);
      }
    } catch {
      // The durable record remains queued. Keep its status visible; a
      // failed retry must never turn into a server-saved acknowledgement.
    } finally {
      setRetryingUid((current) => (current === owner ? null : current));
    }
  }

  /* A save the server refuses for good (its rules, or a record it cannot
     store) fails the same way on every Retry, so without a way to let it
     go the banner stayed for good. */
  async function discardRefused() {
    setConfirmingDiscard(false);
    if (!uid) return;
    haptic();
    try {
      await discardRefusedSaves(uid);
    } catch {
      toast.error("Couldn’t discard on this phone. Try again.");
    }
  }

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
  useTabScrollRestore(uid, location.pathname, tabRoutes, navigationType);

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

      {/* Connectivity and pending local changes use the existing banner.
          Animations gated on `prefersReducedMotion` — the
          height/opacity reveal is decorative, not informational.
          aria-live="polite" announces the banner text regardless of
          whether the transition plays. */}
      <div aria-live="polite">
        <AnimatePresence>
          {(!isOnline || syncLineDue) && (
            <m.div
              key="pending-sync"
              initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { height: 0, opacity: 0 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: DURATION_BASE, ease: EASE_OUT }
              }
              className="overflow-hidden"
            >
              <div className="ds-status-banner ds-status-banner--warning flex-wrap">
                {isOnline ? (
                  <CloudUpload
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 basis-40 break-words">
                  <InlineNumerals>
                    {queueCount > 0
                      ? `${isOnline ? "" : "You’re offline · "}${pendingText}`
                      : "You’re offline"}
                  </InlineNumerals>
                </span>
                {isOnline && failedCount > 0 && (
                  <Button
                    variant="ghost"
                    className="shrink-0 px-2 text-xs text-warning-strong"
                    loading={retryingUid === uid}
                    onClick={retryChanges}
                    aria-label={`Retry syncing ${failedNoun}s`}
                  >
                    Retry
                  </Button>
                )}
                {isOnline && refused > 0 && (
                  <Button
                    variant="ghost"
                    className="shrink-0 px-2 text-xs text-warning-strong"
                    onClick={() => setConfirmingDiscard(true)}
                    aria-label="Discard changes that won’t save"
                  >
                    Discard
                  </Button>
                )}
              </div>
            </m.div>
          )}
          {isOnline && wasOffline && queueCount === 0 && (
            <m.div
              key="back-online"
              initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { height: 0, opacity: 0 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: DURATION_BASE, ease: EASE_OUT }
              }
              className="overflow-hidden"
            >
              <div className="ds-status-banner ds-status-banner--success">
                <Check className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Back online</span>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
      <ConfirmDialog
        open={confirmingDiscard}
        title={
          refused === 1
            ? "Discard the change that won’t save?"
            : `Discard the ${refused} changes that won’t save?`
        }
        description={`Retrying won’t save ${refused === 1 ? "it" : "them"}. Discarding removes ${refused === 1 ? "it" : "them"} from this phone, and ${refused === 1 ? "it" : "they"} can’t be brought back.`}
        confirmLabel="Discard"
        destructive
        onConfirm={discardRefused}
        onCancel={() => setConfirmingDiscard(false)}
      />

      {/* Page fade also gated on reduced motion — the cross-page
          opacity transition is purely cosmetic. Reduced-motion users
          get an instant change. The side gutter is px, as iOS keeps its
          layout margins: in rem it doubled at the largest text sizes and
          took the room words needed. A page drawn in two panes
          (ui/TwoPanes) widens the column where there is room for them,
          the iPhone Duo's inner display open on its side (§14aa). */}
      <main
        id="main-content"
        className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto px-[16px] py-6 sm:py-7 lg:pb-10 split:has-[[data-two-panes]]:max-w-[60rem]"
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
