import { useSocialFeed, type FeedItem } from "@/hooks/useSocialFeed";
import {
  ShareCardSheet,
  type ShareCardSheetData,
} from "@/components/share/ShareCardSheet";
import { useDiscoverFeed } from "@/hooks/useDiscoverFeed";
import { useFeedSubTabFreshness } from "@/hooks/useFeedSubTabFreshness";
import { useUid } from "@/lib/auth";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import {
  MAX_SPACES_IN_FEED,
  useCommunitiesFeed,
} from "@/features/spaces/useCommunitiesFeed";
import { useSpacesDirectory } from "@/features/spaces/useSpacesDirectory";
import { ALL_RACE_FILTERS } from "@/features/spaces/raceBrowse";
import { spaceDef } from "@/features/spaces/spaceDefs";
import SpaceFeedPost from "./SpaceFeedPost";
import ActivityCard from "@/components/social/ActivityCard";
import PeopleToFollowRow from "@/components/social/PeopleToFollowRow";
import PulseLine from "@/components/social/PulseLine";
import { useSuggestedPeople } from "@/hooks/useSuggestedPeople";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import TrajectoryCard from "@/components/social/TrajectoryCard";
import { ActivityCardSkeleton, Held } from "@/components/LoadingSkeleton";
import { Users, Globe } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import SegmentedControl from "@/components/ui/SegmentedControl";
import {
  getPersonalTrajectory,
  type PersonalTrajectory,
} from "@/lib/personalTrajectory";
import {
  shouldRenderFollowingList,
  shouldShowFollowingFeed,
} from "@/lib/socialGates";
import { EmptyState as HexEmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { track as trackSocialEvent } from "@/lib/socialAnalytics";
import type { FeedSubTab } from "./socialTabs";
import { Button } from "@/components/ui/Button";
import { liftPostExerciseCount } from "@/lib/liftPost";

/** The joined-Spaces source keeps its internal URL key, `communities`. */
const FEED_SOURCE_NAMES: Record<FeedSubTab, string> = {
  following: "Following",
  communities: "Spaces",
  explore: "Explore",
};

const NO_POSTS: FeedItem[] = [];

export interface FeedViewProps {
  /** True when the Feed tab is the active top-level tab. Gates the
   *  following feed's enabled flag and the section render. The view
   *  itself stays mounted across tab switches (SOCIAL-HOME-01 Stage A)
   *  so feed state survives exactly as it did pre-extraction, when
   *  every hook lived in Social.tsx. */
  active: boolean;
  feedSubTab: FeedSubTab;
  /** The visit's source is not chosen yet: with none picked, it follows
   *  from whether the person follows anyone, which is still being read.
   *  `feedSubTab` is then only what the source would be for someone who
   *  follows nobody, and nothing is drawn from it. */
  sourcePending?: boolean;
  /** URL-writing callback — stays in the shell since it owns searchParams. */
  selectFeedSubTab: (next: FeedSubTab) => void;
  followingCount: number | null;
  /** The count this phone last read for the account, or null: only for
   *  the shape of what is held while the source is pending. */
  expectedFollowingCount?: number | null;
  /** Who the person follows could not be read; `retryFollowingCount`
   *  reads it again. */
  followingCountFailed?: boolean;
  retryFollowingCount?: () => void;
  followingFeedUnlocked: boolean;
  blockedUsers: Set<string>;
  /** SOCIAL-PRIVACY-01: true once the block list has loaded. Feed reads
   *  are deferred until this is true so blocked content can't flash. */
  blockedReady: boolean;
  hiddenActivityIds: Set<string>;
  /** Open the People search overlay (was the find tab). */
  openPeople: () => void;
  /** Jump to the Together tab. */
  openTogether: () => void;
  /** The shell's pull-to-refresh needs the ACTIVE feed's refresh; the
   *  view publishes it into this ref so refresh keeps working without
   *  lifting the feed hooks out of the view. */
  refreshRef: MutableRefObject<(() => Promise<void>) | null>;
}

export default function FeedView({
  active,
  feedSubTab,
  sourcePending = false,
  selectFeedSubTab,
  followingCount,
  expectedFollowingCount = null,
  followingCountFailed = false,
  retryFollowingCount,
  followingFeedUnlocked,
  blockedUsers,
  blockedReady,
  hiddenActivityIds,
  openPeople,
  openTogether,
  refreshRef,
}: FeedViewProps) {
  // uid scopes the per-sub-tab freshness pointers (SOCIAL-ATTENTION-01)
  // so a shared browser doesn't leak account A's "seen" dots to B.
  const uid = useUid();
  const freshnessUid = uid;

  /* The source on screen, or none while the visit's source is still to
     be chosen. With none, no feed is read, no source is marked, and the
     feed's placeholder stands under the sources: a source drawn before
     the choice is one the person may then be moved off, and the lines
     that come with the choice would land over its posts. */
  const shown: FeedSubTab | null = sourcePending ? null : feedSubTab;

  // Feed hooks — discover only fetches when active (#7)
  /* Following feed is enabled only when the user is on the Feed tab
     AND the Following sub-tab. Previously it fetched on every Social
     mount even when the user landed straight on Discover and never
     opened Following — wasted reads on the cold start.
     SOCIAL-PRIVACY-01: also gate on `blockedReady` so neither feed
     loads until the block list is known — otherwise a blocked user's
     activity flashes on first paint before the client-side filter has
     a set to filter against. */
  const followingFeed = useSocialFeed(
    false,
    blockedUsers,
    active && shown === "following" && blockedReady,
    hiddenActivityIds
  );
  const exploreFeed = useDiscoverFeed(
    active && shown === "explore" && blockedReady,
    blockedUsers,
    hiddenActivityIds
  );
  /* SOC-P3a — the Spaces source: posts from joined spaces as a third
     source. Pass ALL_RACE_FILTERS so international races are never dropped,
     and skip member counts that this view never renders. */
  const { entries: spaceEntries, ready: spacesReady } = useSpacesDirectory(
    true,
    ALL_RACE_FILTERS,
    { skipCounts: true }
  );
  const joinedSpaceIds = useMemo(
    () => spaceEntries.filter((e) => e.joined).map((e) => e.def.id),
    [spaceEntries]
  );
  const communitiesFeed = useCommunitiesFeed(
    active && shown === "communities" && blockedReady && spacesReady,
    joinedSpaceIds
  );
  const visibleSpacePosts =
    blockedReady && spacesReady
      ? communitiesFeed.items.filter(
          (item) =>
            joinedSpaceIds.includes(item.spaceId) &&
            (item.post.authorId === uid ||
              !blockedUsers.has(item.post.authorId))
        )
      : [];
  /* The Spaces stream is known once the blocks, the joined Spaces and a
     read of their posts (this visit's or one kept from earlier in the
     session) are all in. */
  const spacesKnown = blockedReady && spacesReady && communitiesFeed.loaded;

  const activeFeed = shown === "following" ? followingFeed : exploreFeed;
  /* Each source keeps what it read, across switches and for the session
     (`feedSnapshots`), and reads again behind it: the placeholder is only
     for a source with nothing read yet, as Strava and Instagram skeleton
     only a first load. Nothing is drawn until the blocks and hidden posts
     are known (SOCIAL-PRIVACY-01), kept posts included. */
  const drawable = shown !== null && blockedReady;
  const listKnown = drawable && activeFeed.loaded;
  const shownItems = drawable ? activeFeed.items : NO_POSTS;

  /* Soc5b pin (3): subtle new-content dot on inactive Feed sub-tab.
     Compares each sub-tab's newest visible item createdAt against the
     timestamp last seen by the user (persisted in localStorage per
     sub-tab). Dot never renders on the active sub-tab — content is
     visible directly there. */
  // Only what can be drawn counts as seen.
  const followingNewest = drawable
    ? followingFeed.items[0]?.createdAt
    : undefined;
  const exploreNewest = drawable ? exploreFeed.items[0]?.createdAt : undefined;
  const { followingHasNew, exploreHasNew } = useFeedSubTabFreshness({
    activeSubTab: feedSubTab,
    followingNewestCreatedAt: followingNewest,
    exploreNewestCreatedAt: exploreNewest,
    uid: freshnessUid,
  });

  // Soc5: capture initial-render duration. renderStartRef takes its
  // timestamp from the post-mount effect (rather than lazy useState
  // which would trip the react-hooks/purity rule for performance.now()
  // in render). Fires once when the feed first shows something other
  // than its placeholder: the posts (or its empty state), or a failed
  // read. Guarded so the event fires at most once per mount,
  // regardless of sub-tab churn.
  const renderStartRef = useRef<number>(0);
  const renderReportedRef = useRef(false);
  useEffect(() => {
    renderStartRef.current = performance.now();
  }, []);
  const feedShown =
    shown !== null &&
    (listKnown || (!!activeFeed.error && !activeFeed.loading));
  useEffect(() => {
    if (!feedShown || renderReportedRef.current) return;
    if (renderStartRef.current === 0) return;
    const ms = performance.now() - renderStartRef.current;
    trackSocialEvent("social_initial_render_ms", {
      durationMs: Math.round(ms),
    });
    renderReportedRef.current = true;
  }, [feedShown]);

  /* Publish the active feed's refresh into the shell's ref on every
     change so pull-to-refresh always hits the feed the user is
     looking at. Effect-time sync (not render-phase) for the same
     purity reason as the sentinel latest-ref below. */
  useEffect(() => {
    refreshRef.current =
      feedSubTab === "communities"
        ? communitiesFeed.refresh
        : activeFeed.refresh;
  }, [refreshRef, activeFeed.refresh, communitiesFeed.refresh, feedSubTab]);

  /* SOC-P1d — share-card entry from the feed. Built entirely from the
     ALREADY-ENRICHED FeedItem (no per-card reads): a lift card carries
     volume + exercise count, a run card distance/duration/pace. The
     sheet is the existing external share-card generator (same one the
     weekly recap uses). */
  const [shareCardData, setShareCardData] = useState<ShareCardSheetData | null>(
    null
  );
  const openShareCard = (item: FeedItem) => {
    const a = item.activity;
    if (!a) return;
    const created =
      typeof (item.createdAt as { toDate?: () => Date })?.toDate === "function"
        ? (item.createdAt as { toDate: () => Date }).toDate()
        : new Date();
    const date = created.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    setShareCardData(
      item.type === "run"
        ? {
            template: "run",
            handle: item.authorName,
            date,
            // The card's words link to this post's page while it is public.
            postId: item.activityId,
            // ActivityData.distance is metres (ActivityCard divides by
            // 1000 everywhere it renders km) — the sheet wants km.
            distanceKm: (a.distance ?? 0) / 1000,
            durationSec:
              typeof a.duration === "number" ? a.duration : undefined,
            /* Only the NUMBER form can be converted — a stored pace
               string is already-formatted metric text with no way back to
               a value, so an imperial sharer gets no pace stat rather than
               a mislabelled one. */
            paceSecPerKm: typeof a.avgPace === "number" ? a.avgPace : undefined,
            elevationM: a.elevationGain,
          }
        : {
            template: "lift",
            handle: item.authorName,
            date,
            postId: item.activityId,
            totalVolumeKg: a.totalVolume,
            exerciseCount: liftPostExerciseCount(a),
            prCount: a.prCount,
            prExercise: a.prExercise,
          }
    );
  };

  /* SOC-P1c — the points card's data. FeedView owns the
     getPersonalTrajectory fetch (lifted out of TrajectoryCard — same
     one-shot bounded read), fired under exactly the conditions the card
     renders: Following, for anyone who follows someone (at none,
     Following is its empty state). Until 11 November 2026 the friends'
     board took the slot from the second follow; it went (Trim1 call
     3(a)), and the slot is the person's own week for everyone.
     The card sits under the third post, not above the feed. */
  const trajectoryEnabled =
    active &&
    shown === "following" &&
    followingCount !== null &&
    followingCount >= 1;
  const [trajectory, setTrajectory] = useState<PersonalTrajectory | null>(null);
  const [trajectoryLoading, setTrajectoryLoading] = useState(true);
  /* The read below restarts whenever the slot turns on or the account
     changes. The loading flag goes back up in that same render (React's
     "adjust state during render" idiom): raised from the effect, it would
     first commit a render that paints the previous read as this one. */
  const trajectoryFor = trajectoryEnabled && uid ? uid : null;
  const [trajectoryReadFor, setTrajectoryReadFor] = useState(trajectoryFor);
  if (trajectoryReadFor !== trajectoryFor) {
    setTrajectoryReadFor(trajectoryFor);
    if (trajectoryFor !== null) setTrajectoryLoading(true);
  }
  useEffect(() => {
    if (!trajectoryEnabled || !uid) return;
    let cancelled = false;
    getPersonalTrajectory(uid)
      .then((d) => {
        if (!cancelled) setTrajectory(d);
      })
      .catch(() => {
        if (!cancelled) setTrajectory(null);
      })
      .finally(() => {
        if (!cancelled) setTrajectoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trajectoryEnabled, uid]);
  /* The week is "open" (no sessions yet) only once the data says so,
     never while loading. */
  const weekOpen =
    trajectoryEnabled &&
    !trajectoryLoading &&
    trajectory !== null &&
    trajectory.thisWeek.sessions === 0;

  // SOC-P1b — the following ACTIVITY feed renders from the FIRST follow.
  // The old ≥3-follow hard gate hid real activity from a user's first
  // two follows: they followed someone, that person trained, and the
  // feed still read "Follow 3+ to unlock" — a locked door in front of
  // content that already existed.
  // Explore renders for everyone, from day one: the solo-first stack
  // that replaced it for anyone following nobody (Soc8) was retired by
  // the owner on 2026-10-01, so a new person sees real sessions, not
  // four prompts. Following with no follows is its own empty state.
  const showActivityList =
    shown === "explore" ||
    (shown === "following" && shouldRenderFollowingList(followingCount ?? 0));
  /* Explore showing its empty state ("Tropos is quiet right now"): the
     same condition the empty state below is drawn on. */
  const exploreQuiet =
    shown === "explore" &&
    listKnown &&
    shownItems.length === 0 &&
    !exploreFeed.error;

  /* Where the cards that used to sit above the feed go now: the
     Following points card under the third post (or the last, on a
     shorter list, or under the empty state when there are none).
     Posts come first, as on Strava. */
  const pointsActive =
    shown === "following" && followingCount !== null && followingCount >= 1;
  const pointsSlot = pointsActive ? Math.min(3, shownItems.length) : 0;

  /* People to follow, after the second post (or the last, on a shorter
     list, or under the empty state), while the graph is thin: under three follows, the same span
     the follow line above the feed covers. Suggestions cost a bounded
     read, so they stop once someone follows three people. A restricted
     account can't follow, so it sees neither this nor the Follow links. */
  const { isRestricted } = useRestrictedStatus(uid ?? undefined);
  const peopleRowActive =
    active &&
    showActivityList &&
    blockedReady &&
    spacesReady &&
    !isRestricted &&
    followingCount !== null &&
    !followingFeedUnlocked;
  const suggestions = useSuggestedPeople(
    peopleRowActive,
    blockedUsers,
    joinedSpaceIds
  );
  const peopleSlot = peopleRowActive ? Math.min(2, shownItems.length) : 0;

  /* The week card: your own week against last week, unless the week has
     nothing in it yet (a card of zeros says nothing). `followingCount ===
     null` is still loading: render nothing rather than a card that then
     goes. */
  const pointsCard =
    followingCount === null || weekOpen ? null : (
      <TrajectoryCard data={trajectory} loading={trajectoryLoading} />
    );

  // Infinite scroll sentinel — stable ref for loadMore (#21)
  const sentinelRef = useRef<HTMLDivElement>(null);
  const feedLoadMoreRef = useRef(activeFeed.loadMore);
  /* Latest-ref sync moved out of the render body (audit batch 4): a
     render-phase ref write is impure under React 19 StrictMode /
     concurrent rendering (a discarded render would still mutate it).
     The IntersectionObserver callback only reads .current async, after
     effects have run, so effect-time sync is equivalent. */
  useEffect(() => {
    feedLoadMoreRef.current = activeFeed.loadMore;
  }, [activeFeed.loadMore]);
  const { hasMore: feedHasMore, loading: feedLoading } = activeFeed;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          feedLoadMoreRef.current();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [feedHasMore, feedLoading]);

  /* The line above the feed follows from how many people the person
     follows, which is read after the page is drawn: landing then, it
     pushed the feed's placeholder down. So while the source is pending
     the line the phone's last count would bring is drawn unseen, in its
     own markup, and the listener's answer fills it in where it is. The
     last count only holds a place: nothing is said from it, and with
     none kept (a first visit) nothing is held. */
  const headHeld = shown === null;
  const headCount = headHeld ? expectedFollowingCount : followingCount;
  const headThin =
    shown !== "communities" &&
    headCount !== null &&
    headCount > 0 &&
    !(headHeld ? shouldShowFollowingFeed(headCount) : followingFeedUnlocked);
  const headExplainer = (headHeld || shown === "explore") && headCount === 0;

  return (
    <>
      {active && (
        <section aria-label="Activity feed">
          <div className="!mt-3">
            {/* All three sources stay visible. The shared control supplies
                the 44px touch floor and keyboard navigation. Its parts
                wrap rather than cut a source's name at large text on a
                narrow phone. */}
            <SegmentedControl<FeedSubTab>
              ariaLabel="Feed source"
              emphasis="tabs"
              layout="fill-wrap"
              /* None is picked out until the visit's source is chosen. */
              value={shown}
              onChange={(next) => {
                // Record a deliberate selection even when it matches the
                // smart default, so a later count read cannot move it.
                selectFeedSubTab(next);
                if (next !== feedSubTab)
                  trackSocialEvent("social_feed_subtab_changed", {
                    subTab: next,
                  });
              }}
              onReselect={selectFeedSubTab}
              options={(
                ["following", "communities", "explore"] as FeedSubTab[]
              ).map((source) => ({
                value: source,
                label: (
                  <span className="relative inline-flex items-center justify-center gap-1">
                    {FEED_SOURCE_NAMES[source]}
                    {shown !== null &&
                      source !== shown &&
                      (source === "following"
                        ? followingHasNew
                        : source === "explore" && exploreHasNew) && (
                        <>
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-primary"
                          />
                          <span className="sr-only">new content</span>
                        </>
                      )}
                  </span>
                ),
              }))}
            />

            {/* Soc15: other people are training today, whichever source
                is on screen. Social only; nothing below ten sessions. Not
                over Explore's empty state, whose locked headline ("Tropos
                is quiet right now", Soc5) would contradict it. */}
            {!exploreQuiet && <PulseLine />}

            {/* A thin follow graph gets one line and a route to People.
                While the source is pending, the line the last count
                would bring holds its place unseen (`headHeld`). */}
            {headThin && headCount !== null && (
              <p className="mt-1 text-small text-muted-foreground">
                <Held on={headHeld}>
                  You follow{" "}
                  <span className="font-mono tabular-nums font-semibold text-foreground">
                    {headCount}
                  </span>{" "}
                  {headCount === 1 ? "person" : "people"}
                  <span aria-hidden="true"> · </span>
                  <button
                    type="button"
                    onClick={openPeople}
                    className="inline-flex min-h-11 items-center font-semibold link-standalone hover:text-foreground/80 transition-colors"
                  >
                    Find people
                  </button>
                </Held>
              </p>
            )}

            {/* Someone following nobody lands on Explore. One line says
                what it is and how Following fills; the posts follow. */}
            {headExplainer && (
              <p className="mb-3 text-small text-muted-foreground">
                <Held on={headHeld}>
                  Sessions shared publicly. Follow someone to see theirs under
                  Following.
                </Held>
              </p>
            )}

            {/* Following, when who the person follows could not be read:
                neither the posts nor "You don't follow anyone yet" is
                known, so say so and read it again. */}
            {shown === "following" && followingCountFailed && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4 surface-flat"
              >
                <p className="text-small text-muted-foreground">
                  Couldn&rsquo;t load who you follow.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => retryFollowingCount?.()}
                >
                  Try again
                </Button>
              </div>
            )}

            {/* Following, with nobody followed yet: say so, and where to
                find people. (Explore is one tap away on the chip.) */}
            {shown === "following" && followingCount === 0 && (
              <HexEmptyState
                icon={Users}
                headline="You don’t follow anyone yet"
                sub="Follow people to see their sessions here."
                action={{ label: "Find people", onClick: openPeople }}
              />
            )}

            {/* The full-width refresh button that used to live here was
              an unlabelled lone icon between the trajectory card and
              the first activity row — looked like orphan chrome. The
              feed already has pull-to-refresh wired via the touch
              handlers on this container, so the button was redundant
              affordance for the same action. Removed in PR-bug-fix. */}

            {/* The hook keeps the raw error for the log; it is the SDK's
                text ("Missing or insufficient permissions."), not a
                sentence for the person. */}
            {shown === "following" && followingFeed.error && (
              <ErrorState
                title="Couldn’t load your feed"
                description="Check your connection and try again."
                retry={{ label: "Retry", onClick: followingFeed.refresh }}
              />
            )}

            {/* Sprint 5: Discover feed errors now surface a retry banner
              instead of falling through to the "Be the first to share"
              empty state. Pre-Sprint-5 a network failure read as "the
              community has nothing to show you" — a lie that damaged
              trust on every offline open. The banner only shows when
              we have no items AND there's an error; if cached items
              exist they keep rendering and the user can pull to
              refresh. */}
            {shown === "explore" &&
              exploreFeed.error &&
              exploreFeed.items.length === 0 &&
              !exploreFeed.loading && (
                <ErrorState
                  title="Couldn’t load the community feed"
                  description="Check your connection and try again."
                  retry={{ label: "Retry", onClick: exploreFeed.refresh }}
                />
              )}

            {/* Joined-Space posts, newest first. Props and comments work
                here as on the post page; each card links straight there. */}
            {shown === "communities" && (
              <div className="space-y-3 mt-4">
                {joinedSpaceIds.length > MAX_SPACES_IN_FEED && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3.5 py-2">
                    <p className="text-xs text-muted-foreground">
                      Showing posts from {MAX_SPACES_IN_FEED} of your{" "}
                      <span className="font-mono tabular-nums">
                        {joinedSpaceIds.length}
                      </span>{" "}
                      Spaces.
                    </p>
                    <Button variant="ghost" onClick={openTogether}>
                      Browse all
                    </Button>
                  </div>
                )}
                {!spacesKnown && visibleSpacePosts.length === 0 && (
                  <div
                    className="space-y-3"
                    aria-live="polite"
                    aria-label="Loading posts from your Spaces"
                  >
                    <ActivityCardSkeleton stagger={0} />
                    <ActivityCardSkeleton stagger={1} />
                  </div>
                )}
                {spacesKnown && visibleSpacePosts.length === 0 && (
                  <HexEmptyState
                    icon={Users}
                    headline={
                      joinedSpaceIds.length === 0
                        ? "Join a space to fill this feed"
                        : "Your spaces are quiet right now"
                    }
                    sub={
                      joinedSpaceIds.length === 0
                        ? "Posts from the spaces you join appear here."
                        : "When members post in your spaces, their posts appear here."
                    }
                    action={{ label: "Browse spaces", onClick: openTogether }}
                  />
                )}
                {visibleSpacePosts.map((item) => {
                  const def = spaceDef(item.spaceId);
                  if (!def) return null;
                  return (
                    <SpaceFeedPost
                      key={`${uid ?? "signed-out"}:${item.spaceId}/${item.postId}`}
                      spaceId={item.spaceId}
                      spaceName={def.name}
                      postId={item.postId}
                      post={item.post}
                      uid={uid}
                      onRemoved={() =>
                        communitiesFeed.remove(item.spaceId, item.postId)
                      }
                    />
                  );
                })}
              </div>
            )}

            {showActivityList && (
              <div className="space-y-3">
                {shownItems.map((item, i) => (
                  <Fragment key={item.id}>
                    <ActivityCard
                      feedItem={item}
                      /* SOC-P1d: the card's share affordance was orphaned —
                         ActivityCard supported onShare but no feed surface
                         ever passed it, so Share2 never rendered where
                         finished sessions are displayed. Own cards only:
                         sharing someone ELSE's session raises consent
                         questions this deliberately doesn't open. */
                      onShare={
                        item.authorId === uid ? openShareCard : undefined
                      }
                      /* Explore is where people you don't follow post;
                         Following is, by definition, people you do. */
                      followAuthor={shown === "explore" && !isRestricted}
                    />
                    {i + 1 === peopleSlot && (
                      <PeopleToFollowRow
                        people={suggestions.people}
                        onFollowed={suggestions.remove}
                        onSeeAll={openPeople}
                      />
                    )}
                    {i + 1 === pointsSlot && pointsCard}
                  </Fragment>
                ))}
              </div>
            )}

            {shareCardData && (
              <ShareCardSheet
                open
                onOpenChange={(o) => {
                  if (!o) setShareCardData(null);
                }}
                data={shareCardData}
              />
            )}

            {/*
            Two different loading states:
              - First load (nothing read yet for this source) — render 3
                staggered skeleton cards so the feed surface has visual
                weight while waiting for the first batch. A source read
                before shows what it read while it reads again.
              - Pagination load (items already present) — keep the
                small centred spinner; full skeletons below real
                cards would be visually noisy.
          */}
            {(shown === null ||
              (!listKnown && !activeFeed.error && showActivityList)) && (
              <div
                className="space-y-3"
                aria-live="polite"
                aria-label="Loading feed"
              >
                <ActivityCardSkeleton stagger={0} />
                <ActivityCardSkeleton stagger={1} />
                <ActivityCardSkeleton stagger={2} />
              </div>
            )}
            {activeFeed.loadingMore && shownItems.length > 0 && (
              <div className="flex items-center justify-center py-4">
                <Spinner size="sm" variant="muted" label="Loading more posts" />
              </div>
            )}

            {/* Infinite scroll sentinel */}
            {activeFeed.hasMore &&
              !activeFeed.loading &&
              shownItems.length > 0 && (
                <div ref={sentinelRef} className="h-1" aria-hidden="true" />
              )}

            {/* Empty state — show when no results AND no error to retry.
              The error case renders its own retry banner above
              (Sprint 5) so the empty state would be a duplicate
              "nothing to see here" + "actually, there was an error"
              double message. */}
            {listKnown &&
              shownItems.length === 0 &&
              showActivityList &&
              !(shown === "explore" && exploreFeed.error) && (
                <div className="mt-6" aria-live="polite">
                  {shown === "explore" ? (
                    /* Soc5 locked Explore empty-state copy. Explore is a
                   consume-others'-content surface — Tropos's
                   positioning is calm/honest about a small network
                   rather than pushing the user to create content
                   themselves (which is what the Following empty
                   state implicitly does via "find people"). No
                   action CTA per the lock. */
                    /* SOCIAL-HOME-01: the dead end routes somewhere
                       useful — Together holds the user's Circles and
                       the cold-start selector, which don't depend on
                       anyone else posting. Supersedes the Soc5
                       no-CTA lock. */
                    <HexEmptyState
                      icon={Globe}
                      headline="Tropos is quiet right now"
                      sub="Your circles don’t need a crowd"
                      action={{
                        label: "Open Together",
                        onClick: openTogether,
                      }}
                    />
                  ) : (
                    /* Following, with people followed but nothing from
                       them yet. Below three follows the line above the
                       feed already carries Find people, so this doesn't
                       repeat it. */
                    <HexEmptyState
                      compact
                      icon={Users}
                      headline="Nothing from people you follow yet"
                      sub="When they share a session, it shows here."
                      action={
                        followingFeedUnlocked
                          ? { label: "Find people", onClick: openPeople }
                          : undefined
                      }
                    />
                  )}
                </div>
              )}

            {/* With no posts to sit between, the row and the points card
                follow the empty state rather than leaving the feed. */}
            {listKnown &&
              shownItems.length === 0 &&
              showActivityList &&
              !(shown === "explore" && exploreFeed.error) &&
              ((peopleRowActive && suggestions.people.length > 0) ||
                (pointsActive && pointsCard)) && (
                <div className="mt-4 space-y-3">
                  {peopleRowActive && (
                    <PeopleToFollowRow
                      people={suggestions.people}
                      onFollowed={suggestions.remove}
                      onSeeAll={openPeople}
                    />
                  )}
                  {pointsActive && pointsCard}
                </div>
              )}
          </div>
        </section>
      )}
    </>
  );
}
