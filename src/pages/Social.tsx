import { useHiddenActivities } from "@/hooks/useHiddenActivities";
import { useBlockedUsers } from "../hooks/useBlockedUsers";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import PullToRefreshIndicator from "@/components/ui/PullToRefreshIndicator";
import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  Suspense,
} from "react";
import { EASE_MOVE_CSS } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useSearchParams } from "react-router-dom";
import { useUid } from "@/lib/auth";
import { SOCIAL_TAB_RETAP_EVENT } from "@/lib/tabRetap";
import { useFollowingCount } from "@/hooks/useFollowingCount";
/* SOCIAL-HOME-01 Stage A: the three tab sections are extracted into
   view components (mechanical decomposition, zero behaviour change).
   Each view stays MOUNTED at all times — exactly like the hooks all
   lived in this file pre-extraction — and gates its own section JSX
   on `active` / the overlay state, so feed items, search text and
   sheet state survive tab switches precisely as before. */
import FeedView from "../components/social/views/FeedView";
import CommunityView from "../components/social/views/CommunityView";
import PeopleView from "../components/social/views/PeopleView";
import SpacesDirectory from "@/features/spaces/SpacesDirectory";
import { X, Search, Bell } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import SectionHeading from "@/components/ui/SectionHeading";
import { useFollowRequests } from "@/hooks/useFollowRequests";
import { useNotifications } from "@/hooks/useNotifications";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { lazyRetry } from "@/lib/lazyRetry";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import { loadShareCardSheet } from "@/components/share/loadShareCardSheet";
import { shouldShowFollowingFeed } from "@/lib/socialGates";
import PageShell from "@/components/ui/PageShell";
import { useBackDismiss } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { track as trackSocialEvent } from "@/lib/socialAnalytics";

/* SOCIAL-HOME-01: the page leads with shared goals. Two top-level
   tabs — Together (Circles + Spaces + Challenges) and
   Feed. People is no longer a tab: it's a lazily-opened full-screen
   search surface reached from the header (or a ?tab=find link, which
   the app builds). The feed sub-tab stays `explore` (public activity).
   The tab types live in views/socialTabs.ts so the views can import
   them without a page↔view module cycle. */
import type {
  SocialTab,
  FeedSubTab,
} from "../components/social/views/socialTabs";
export type { SocialTab, FeedSubTab };

const loadNotifications = () =>
  import("@/components/social/NotificationsSheet");
const NotificationsSheet = lazyRetry(loadNotifications);
/* The bell is on both tabs, a feed card's Share on one: both are ready
   before the first tap. */
const SHEETS_AHEAD = [loadNotifications, loadShareCardSheet];

export default function Social() {
  useLoadAhead(SHEETS_AHEAD);
  const uid = useUid();
  const {
    count: followingCount,
    kept: keptFollowingCount,
    failed: followingCountFailed,
    refresh: refreshFollowing,
  } = useFollowingCount();
  /* useBlockedUsers now returns { blocked, addBlocked, removeBlocked }
     so ActivityCard can mutate the shared set after a block write
     completes. We only care about the Set here for filtering — the
     mutators are consumed by ActivityCard which calls useBlockedUsers
     itself. The module-level cache keeps the two instances in sync. */
  const { blocked: blockedUsers, ready: blockedReady } = useBlockedUsers();
  // S4c: the posts the person hid filter the feed alongside blocked
  // users. Kept in the account since App1 Q38 (Settings → Social &
  // privacy → Hidden posts), so the feed waits for the list as it waits
  // for the blocks: a hidden post must not flash in before it is known.
  const { hidden: hiddenActivityIds, ready: hiddenReady } =
    useHiddenActivities();

  // Soc5: top-level tab persisted via URL search param. Lets external
  // links (notifications, share cards, the bottom-nav re-tap pattern)
  // deep-link directly to a tab and means browser back/forward
  // navigates between tabs naturally. URL writes are {replace:true}
  // so each tab tap doesn't accumulate browser history entries.
  // With no `?tab=`, the visit's own default below decides.
  const [searchParams, setSearchParams] = useSearchParams();
  /* Social opens on Together on every visit (owner, 29 November 2026:
     "When you go into Social it should just be on the Together part"),
     whoever the viewer follows. Only ?tab=feed opens Feed; any other
     value lands on Together, ?tab=together and ?tab=find (the search
     overlay, opened by the effect below) among them. This reverses Mob2
     call 6, which opened on Feed once the viewer followed anyone and
     showed neither tab until the follow count came in. */
  const tabFromUrl = searchParams.get("tab");
  /* Whether the viewer followed anyone when the count first came in
     (false when it could not be read): the feed's source (below) opens
     from it. */
  const [openedFollowing, setOpenedFollowing] = useState<boolean | null>(null);
  if (
    openedFollowing === null &&
    (followingCount !== null || followingCountFailed)
  ) {
    setOpenedFollowing((followingCount ?? 0) > 0);
  }
  const tab: SocialTab = tabFromUrl === "feed" ? "feed" : "together";

  // Slide the active content only. Changing tabs keeps both data owners
  // mounted without holding a snapshot of the previous feed or its photos.
  const panel = useRef<HTMLDivElement>(null);
  const previousTab = useRef(tab);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const changed = previousTab.current !== tab;
    previousTab.current = tab;
    if (!changed || reduced || !panel.current?.animate) return;
    const slide = panel.current.animate(
      [
        { opacity: 0, transform: `translateX(${tab === "feed" ? 20 : -18}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 425, easing: EASE_MOVE_CSS }
    );
    return () => slide.cancel();
  }, [tab, reduced]);

  /* People overlay — a full-screen search surface, not a tab. State-
     driven like NotificationsSheet; a ?tab=find link opens it once on
     arrival and normalises the URL to Together so back/refresh behave
     predictably. */
  /* Every URL write here sets one param in place ({replace:true}). */
  const setParam = useCallback(
    (key: "tab" | "feed", value: string) => {
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          updated.set(key, value);
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [searchKind, setSearchKind] = useState<"people" | "spaces">("people");
  const [spaceQuery, setSpaceQuery] = useState("");
  /** The search as it always opens: on People, with nothing typed. */
  const openSearch = useCallback(() => {
    setSearchKind("people");
    setSpaceQuery("");
    setPeopleOpen(true);
  }, []);
  const findHandledRef = useRef(false);
  useEffect(() => {
    if (tabFromUrl !== "find") {
      findHandledRef.current = false;
      return;
    }
    if (findHandledRef.current) return;
    findHandledRef.current = true;
    openSearch();
    setParam("tab", "together");
  }, [tabFromUrl, setParam, openSearch]);
  const openPeople = useCallback(() => {
    haptic("light");
    openSearch();
    trackSocialEvent("social_tab_selected", { tab: "find" });
  }, [openSearch]);
  const closePeople = useCallback(() => setPeopleOpen(false), []);
  useBackDismiss(peopleOpen, closePeople);

  const setTab = useCallback(
    (next: SocialTab) => {
      setParam("tab", next);
      trackSocialEvent("social_tab_selected", { tab: next });
    },
    [setParam]
  );

  // Explicit source selection always wins. Otherwise a visit opens on
  // Following once the person follows anyone, Explore before that, and
  // stays there. A follow made during the visit doesn't move them: the
  // Following feed fills only with posts made after a follow, so switching
  // on the first one emptied the screen under the tap. The next visit
  // opens on Following.
  const feedFromUrl = searchParams.get("feed");
  const chosenFeed: FeedSubTab | null =
    feedFromUrl === "following" ||
    feedFromUrl === "explore" ||
    feedFromUrl === "communities"
      ? feedFromUrl
      : null;
  /* With no source chosen, the visit's source follows from whether the
     person follows anyone, and until that is read (or its read fails)
     there is no source: the feed keeps its placeholder up. Opening on
     Explore meanwhile draws Explore's posts and then replaces them with
     Following's, with the lines above the feed landing over them. */
  const feedSourcePending = chosenFeed === null && openedFollowing === null;
  const feedSubTab: FeedSubTab =
    chosenFeed ?? (openedFollowing ? "following" : "explore");
  const selectFeedSubTab = useCallback(
    (next: FeedSubTab) => setParam("feed", next),
    [setParam]
  );

  /* The old Soc5c smart default (send brand-new users to the People
     tab) is gone: Together is the default surface and owns the
     cold-start state directly (the goal selector), so new users land
     somewhere useful without a redirect. */

  // Zero follows no longer swaps the feed for a stack of prompts. The
  // solo-first layout (Soc8) was retired on 2026-10-01: a new person
  // lands on Explore (the default above) and sees what people share
  // publicly, with one line on how Following fills.

  // The activity list renders from the first follow. At three follows the
  // progress prompt gives way to the standard empty-state treatment.
  const followingFeedUnlocked = shouldShowFollowingFeed(followingCount ?? 0);

  // In-app social notification tray (kudos / comment / follow). Closes the
  // engagement loop — the server already writes these; this surfaces them.
  const [showNotifications, setShowNotifications] = useState(false);
  const notifications = useNotifications();
  /* What the inbox marks as new: whatever came since it was last open. Read
     as it opens, since opening it is what clears the bell. */
  const [inboxNewSince, setInboxNewSince] = useState(0);
  /* Read before the bell is tapped when there is word of a request, so the
     inbox opens with it in place, and again when another comes. */
  const newestRequest = notifications.items.find(
    (n) => n.type === "follow_request"
  )?.id;
  const followRequests = useFollowRequests(
    showNotifications || newestRequest !== undefined,
    /* And as either list opens or closes: one may have been answered in
       the other. */
    `${newestRequest}/${showNotifications}/${peopleOpen}`
  );
  const peopleDialogRef = useFocusTrap<HTMLDivElement>(peopleOpen);

  useEffect(() => {
    if (!peopleOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        haptic("light");
        setPeopleOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [peopleOpen]);

  // Pull-to-refresh with iOS conflict fix (#9).
  // Soc5 cross-cutting pin: pull-to-refresh re-fetches the active
  // tab's data — feed view re-pulls the active feed, Together
  // re-pulls its sections. Hook
  // owns gesture state + state-machine; this page owns the per-tab
  // refresh action via the onRefresh callback.
  // Extracted into src/hooks/usePullToRefresh.ts so History + Food
  // share the same gesture implementation rather than triplicating
  // ~50 lines of identical touch-handling code.
  /* Stage A: the feed + community refresh actions live inside FeedView /
     CommunityView (which own those hooks now). Each view publishes
     its refresh fn into a ref the shell holds, so pull-to-refresh
     keeps working without lifting the feed hooks. */
  const feedRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const communityRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const performRefresh = useCallback(async () => {
    refreshFollowing();
    if (tab === "feed") {
      await feedRefreshRef.current?.();
    } else {
      await communityRefreshRef.current?.();
    }
    // People overlay: search results are user-driven; no refresh action.
  }, [tab, refreshFollowing]);

  const {
    isRefreshing: pullRefreshing,
    pull,
    readyAt: pullReadyAt,
    triggerRefresh,
    bindProps: pullBindProps,
  } = usePullToRefresh({ onRefresh: performRefresh });

  /* Soc5 cross-cutting pin (3): listen for the bottom-nav retap event
     dispatched by either tab bar (`retapTab`) when the user taps the
     already-active Social tab. Reuses the hook's triggerRefresh so
     behaviour stays consistent across the two entry points (gesture +
     retap). The scroll-to-top happens in `retapTab` before the dispatch. */
  useEffect(() => {
    const onRetap = () => {
      void triggerRefresh();
    };
    window.addEventListener(SOCIAL_TAB_RETAP_EVENT, onRetap);
    return () => window.removeEventListener(SOCIAL_TAB_RETAP_EVENT, onRetap);
  }, [triggerRefresh]);

  return (
    <PageShell
      {...pullBindProps}
      title="Social"
      /* Together's hero (the person's race, or the weekly challenge) names
         the screen, so no large title sits above it (DS4, Soc16): the
         title is for screen readers, and the Together/Feed switch takes
         its place beside search and notifications, one row of chrome. */
      titleHidden
      lead={
        <SegmentedControl
          ariaLabel="Social section"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            /* Together leads (SOCIAL-HOME-01). ?tab=find opens the People
               overlay. */
            { value: "together", label: "Together" },
            { value: "feed", label: "Feed" },
          ]}
        />
      }
      actions={
        <>
          {/* It finds people, Spaces and races, so it is not "Find people":
              VoiceOver and Voice Control have only this name to go by. */}
          <IconButton
            aria-label="Search"
            icon={<Search className="size-5" />}
            variant="ghost"
            onClick={openPeople}
          />
          <div className="relative">
            <IconButton
              aria-label={
                notifications.unreadCount > 0
                  ? `Notifications, ${notifications.unreadCount} unread`
                  : "Notifications"
              }
              icon={<Bell className="size-5" />}
              variant="ghost"
              onClick={() => {
                haptic("light");
                setInboxNewSince(notifications.lastSeenMs);
                setShowNotifications(true);
                if (!notifications.error) notifications.markAllSeen();
              }}
            />
            {notifications.unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center text-caption font-mono font-bold text-primary-foreground pointer-events-none bg-primary-strong">
                {notifications.unreadCount > 9
                  ? "9+"
                  : notifications.unreadCount}
              </span>
            )}
          </div>
        </>
      }
    >
      <PullToRefreshIndicator
        pull={pull}
        readyAt={pullReadyAt}
        refreshing={pullRefreshing}
        label={tab === "feed" ? "Refreshing feed" : "Refreshing together"}
      />

      {showNotifications && (
        <Suspense fallback={null}>
          <NotificationsSheet
            open={showNotifications}
            onOpenChange={(open) => {
              setShowNotifications(open);
              /* A row that arrived while the tray was open has been seen
                 too: closing it leaves no dot on the Social tab (App1 Q34). */
              if (!open && !notifications.error) notifications.markAllSeen();
            }}
            items={notifications.items}
            loading={notifications.loading}
            error={notifications.error}
            onRetry={notifications.retry}
            newSince={inboxNewSince}
            followRequests={followRequests}
            onSeeRequests={openPeople}
          />
        </Suspense>
      )}

      <div ref={panel}>
        {/* ========== FEED TAB ========== */}
        <FeedView
          active={tab === "feed"}
          openPeople={openPeople}
          openTogether={() => setTab("together")}
          feedSubTab={feedSubTab}
          sourcePending={feedSourcePending}
          selectFeedSubTab={selectFeedSubTab}
          followingCount={followingCount}
          expectedFollowingCount={keptFollowingCount}
          followingCountFailed={followingCountFailed}
          retryFollowingCount={refreshFollowing}
          followingFeedUnlocked={followingFeedUnlocked}
          blockedUsers={blockedUsers}
          blockedReady={blockedReady && hiddenReady}
          hiddenActivityIds={hiddenActivityIds}
          refreshRef={feedRefreshRef}
        />

        {/* ========== TOGETHER TAB ==========
            The shared-goal surface: Discover, This week, then Circles. */}
        <CommunityView
          active={tab === "together"}
          uid={uid ?? undefined}
          blockedUsers={blockedUsers}
          refreshRef={communityRefreshRef}
        />
      </div>

      {/* ========== PEOPLE OVERLAY ==========
          The old People tab as a lazily-opened full-screen search
          surface (header Search icon, or a ?tab=find link). The view
          stays mounted (search state survives close/reopen, same as the
          old tab switches); the overlay chrome only exists while open. */}
      {peopleOpen && (
        <div
          ref={peopleDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          className="fixed inset-0 z-50 bg-background overflow-y-auto overscroll-contain pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]"
        >
          <div className="max-w-lg mx-auto px-4 pt-3 pb-[calc(2rem+var(--safe-bottom))] space-y-4">
            <div className="flex items-center gap-2">
              <IconButton
                aria-label={
                  searchKind === "people"
                    ? "Close people search"
                    : "Close search"
                }
                icon={<X className="size-5" />}
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  setPeopleOpen(false);
                }}
              />
              <SectionHeading as="h2">Search</SectionHeading>
            </div>
            <SegmentedControl
              ariaLabel="Search category"
              layout="fill-wrap"
              value={searchKind}
              onChange={setSearchKind}
              options={[
                { value: "people", label: "People" },
                { value: "spaces", label: "Spaces & races" },
              ]}
            />
            {searchKind === "spaces" ? (
              <SpacesDirectory
                searchOnly
                query={spaceQuery}
                onQueryChange={setSpaceQuery}
              />
            ) : null}
            <PeopleView
              active={peopleOpen && searchKind === "people"}
              blockedUsers={blockedUsers}
              blockedReady={blockedReady}
              openTogether={() => {
                setPeopleOpen(false);
                setTab("together");
              }}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
