/**
 * Community Space page (Spc1 PR2 shell + PR3 posting).
 *
 * The Space's photograph from the top of the screen with its name, its
 * size and this week's post count on it, the week's training in figures that name no one once enough
 * members trained (Run27 call 11), one small membership control (Join, or
 * Joined with a confirmed Leave) and Share, which hands the Space's link to
 * the share sheet or copies it. Below it: the tagline, the race header on
 * race spaces, any pinned Tropos Team note, then the members' posts, a page
 * at a time with Load more, and beside them (Sessions) the sessions members
 * shared with everyone, as Strava's club Recent Activity. The retired weekly
 * coach posts and blocked authors are filtered out. An empty space offers
 * to share the member's last session. Post cards carry the moderation kit
 * (author delete / report / block) and likes and comments.
 */
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { goBackOr } from "@/lib/backNavigation";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import {
  formatDayMonthYear,
  formatShortWeekdayDayMonth,
  joinFacts,
} from "@/utils/formatters";
import {
  ChevronLeft,
  Check,
  ExternalLink,
  Flag,
  Heart,
  Medal,
  MessagesSquare,
  Mountain,
  PenLine,
  Plane,
  Share,
  Sprout,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  LiftIcon,
  RunIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { Bar, LineBar } from "@/components/LoadingSkeleton";
import { toast } from "@/lib/toast";
import { THEME } from "@/lib/theme";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonClasses";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { HeroTitle, PhotoHeroFrame } from "@/components/home/SessionHero";
import MapDisc from "@/components/run/MapDisc";
import SectionHeading from "@/components/ui/SectionHeading";
import Select from "@/components/ui/Select";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import {
  spaceDef,
  isTrainableRaceEvent,
  raceEventPlanDistance,
  type SpaceEventInfo,
} from "@/features/spaces/spaceDefs";
import { raceDistanceLabel } from "@/features/spaces/raceBrowse";
import RaceTicket from "@/features/spaces/RaceTicket";
import { raceEntryLink } from "@/features/spaces/raceEntry";
import {
  raceEventDates,
  formatRaceEventDate,
} from "@/features/spaces/raceDates";
import {
  resolveRaceEvent,
  useRaceEventOverrides,
} from "@/features/spaces/raceEventOverrides";
import { useSpaceMembership } from "@/features/spaces/useSpaceMembership";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import SpacePostCard from "@/features/spaces/SpacePostCard";
import { SPACE_ACCENT_HEX } from "@/features/spaces/spaceAccent";
import { useSpacePostLikes } from "@/features/spaces/useSpacePostLikes";
import RaceIdentityToggle from "@/features/spaces/RaceIdentityToggle";
import SpaceCommentSheet from "@/features/spaces/SpaceCommentSheet";
import SpacePostComposer from "@/features/spaces/SpacePostComposer";
import {
  withEdit,
  type SpacePostEdited,
} from "@/features/spaces/publishSpacePost";
import { useRecentSessions } from "@/features/spaces/useRecentSessions";
import {
  countPostsThisWeek,
  spaceHeroMeta,
} from "@/features/spaces/spaceHeroMeta";
import { planGroupHeroLine, planGroupRace } from "@/features/spaces/planGroup";
import { useRaceCohort } from "@/features/spaces/useRaceCohort";
import { useSpaceWeek } from "@/features/spaces/useSpaceWeek";
import { spaceWeekLine } from "@/features/spaces/spaceWeek";
import { shareSpace } from "@/features/spaces/shareSpace";
import { lazyRetry } from "@/lib/lazyRetry";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import {
  isMemberFacing,
  type SpacePostDoc,
} from "@/features/spaces/spaceTypes";

const ICON_MAP: Record<string, LucideIcon | TroposIcon> = {
  sprout: Sprout,
  zap: Zap,
  heart: Heart,
  footprints: RunIcon,
  mountain: Mountain,
  dumbbell: LiftIcon,
  medal: Medal,
  plane: Plane,
  flag: Flag,
};

const ELEVATION_LABEL: Record<
  NonNullable<SpaceEventInfo["elevation"]>,
  string
> = {
  flat: "Flat course",
  rolling: "Rolling course",
  hilly: "Hilly course",
};

/**
 * Race event header (races plan PR3) — the event-metadata block for
 * kind === "race" spaces: distance/elevation chips, race day, city,
 * the "Train for this race" CTA (Door 1 — deep-links to the run-plan
 * editor prefilled; Q1's no-inline-edit lock), "Enter this race" to the
 * organiser's entry page while the race is ahead (Reg1: secondary, since
 * Train for this race and Join are the page's main actions; it opens in
 * the system browser, as every target="_blank" link does in the iPhone
 * app), the official-site link only when there is no entry button (one
 * link out per race, owner 2026-11-23), and the Q10
 * not-affiliated line. Join stays a separate action below — joining
 * never sets the race.
 */
function RaceEventHeader({
  spaceId,
  name,
  event,
}: {
  spaceId: string;
  name: string;
  event: SpaceEventInfo;
}) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const todayKey = localDateString();
  const past = event.dateKey < todayKey;
  const trainable = isTrainableRaceEvent(event);
  const isYourRace = profile?.raceGoal?.eventSpaceId === spaceId;
  const dates = raceEventDates(event);
  const [chosenDay, setChosenDay] = useState("");
  const trainingDate =
    dates.length === 1
      ? dates[0]
      : dates.includes(chosenDay) && chosenDay >= todayKey
        ? chosenDay
        : "";
  const raceDay = formatRaceEventDate(event, true);
  const shortDay = formatRaceEventDate(event);
  const entry = raceEntryLink(event, todayKey);

  // The countdown and circle share one finish date. Before assignment,
  // use the first day still ahead. The ticket keeps the full weekend.
  const goalDate = isYourRace && profile?.raceGoal?.targetDate;
  const targetDate =
    goalDate && dates.includes(goalDate)
      ? goalDate
      : trainingDate || dates.find((date) => date >= todayKey) || event.dateKey;
  const daysToGo = Math.round(
    (parseLocalDate(targetDate).getTime() -
      parseLocalDate(todayKey).getTime()) /
      86_400_000
  );
  const elevation = event.elevation && ELEVATION_LABEL[event.elevation];

  return (
    <div className="space-y-4">
      {/* How long is left is what a race's page is opened for: it was a
          date to count from, in a card over five buttons. */}
      <div>
        {past ? (
          <p className="text-h3 font-bold text-foreground">
            Next date to be announced
          </p>
        ) : daysToGo < 0 ? (
          <p className="text-h3 font-bold text-foreground">
            Your race day has passed
          </p>
        ) : daysToGo > 0 ? (
          <p data-testid="race-days-to-go" className="text-foreground">
            <span className="text-display font-extrabold leading-none font-figure">
              {daysToGo}
            </span>{" "}
            <span className="text-h3 font-semibold">
              {daysToGo === 1 ? "day to go" : "days to go"}
            </span>
          </p>
        ) : (
          <p className="text-h3 font-bold text-foreground">Race day</p>
        )}
        <p className="mt-1 text-sm text-muted-foreground">
          {joinFacts([past ? `Last edition: ${shortDay}` : raceDay, elevation])}
        </p>
      </div>

      {trainable && !past && !isYourRace && dates.length > 1 && (
        <div className="space-y-1">
          <label htmlFor="space-race-day" className="text-sm font-medium">
            Your assigned race day
          </label>
          <Select
            id="space-race-day"
            value={trainingDate}
            onChange={(e) => setChosenDay(e.target.value)}
          >
            <option value="">Choose a day</option>
            {dates
              .filter((d) => d >= todayKey)
              .map((d) => (
                <option key={d} value={d}>
                  {formatShortWeekdayDayMonth(parseLocalDate(d))}
                </option>
              ))}
          </Select>
        </div>
      )}

      {isYourRace ? (
        <div className="flex items-center gap-2 rounded-xl bg-running/10 px-3.5 py-3">
          <Check className="size-4 shrink-0 text-running-strong" aria-hidden />
          <p className="text-sm font-semibold text-foreground">
            Your race ·{" "}
            {profile?.raceGoal?.targetDate
              ? formatDayMonthYear(parseLocalDate(profile.raceGoal.targetDate))
              : shortDay}
          </p>
        </div>
      ) : (
        trainable &&
        !past && (
          <Button
            variant="sport"
            fullWidth
            disabled={!trainingDate}
            onClick={() => {
              haptic("light");
              navigate(
                `/settings/run-plan?distance=${raceEventPlanDistance(event)}&date=${
                  trainingDate
                }&eventName=${encodeURIComponent(name)}&spaceId=${spaceId}`
              );
            }}
          >
            Train for this race
          </Button>
        )
      )}

      {!trainable && (
        <p className="text-sm text-muted-foreground">
          Tropos has no plan for this distance yet. Visit the organiser for
          event preparation and entry details.
        </p>
      )}

      {/* The two ways on that are not training: side by side, one under
          the other where larger text needs the width. */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2 [&>*]:min-w-[min(10em,100%)] [&>*]:flex-1 [&>*]:px-2">
          {entry && (
            <a
              href={entry.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Enter this race on the organiser’s website, outside Tropos"
              className={buttonClasses({
                variant: "secondary",
                className: "gap-2",
              })}
            >
              Enter this race
              <ExternalLink className="size-4 shrink-0" aria-hidden />
            </a>
          )}
          {!entry && (
            <a
              href={event.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({
                variant: "secondary",
                className: "gap-2",
              })}
            >
              Visit official website
              <ExternalLink className="size-4 shrink-0" aria-hidden />
            </a>
          )}
          {targetDate >= todayKey && (
            <Button
              variant="secondary"
              onClick={() => {
                haptic("light");
                navigate(
                  `/social?tab=together&circleCreate=race&circleTitle=${encodeURIComponent(name)}&circleDate=${encodeURIComponent(targetDate)}`
                );
              }}
            >
              Start a race circle
            </Button>
          )}
        </div>
        {entry?.note && (
          <p className="text-sm text-muted-foreground">{entry.note}</p>
        )}
      </div>

      <p className="text-micro text-muted-foreground">
        Community space, not affiliated with the event.
      </p>
    </div>
  );
}

/* Join and Joined on the photograph: scrim glass. The scrim is the inline
   style, which the ghost variant's hover tint cannot grey on a pointer
   (the web preview); under Reduce Transparency an important black outranks
   it. */
const PHOTO_CHIP =
  "rounded-full text-white backdrop-blur-md border border-white/20 transparency-reduce:backdrop-blur-none transparency-reduce:bg-black!";

type PostItem = SpacePostDoc & { id: string };

/* The members' sessions (Run27 call 11) load with their view: a visit that
   stays on Posts reads and downloads none of it. */
const SpaceSessionList = lazyRetry(
  () => import("@/features/spaces/SpaceSessionList")
);

/** The members' sessions' place while their chunk loads. */
const SESSIONS_PLACEHOLDER = (
  <div
    className="h-24 rounded-2xl bg-muted/40 motion-safe:animate-pulse"
    aria-hidden
  />
);

/**
 * The members' half of the page while the Space's posts are read: its
 * heading, the Posts and Sessions switch and a first post, as bars.
 *
 * The Tropos Team's pinned notes come in that same read and stand above
 * the members' half. Drawn before the read, the heading and the switch
 * are on screen when a note lands over them and pushes them down the
 * page. So until the read has answered or failed the half is this
 * placeholder, and a note and the half under it are drawn together.
 */
const MEMBERS_PLACEHOLDER = (
  <div
    role="status"
    aria-label="Loading posts"
    className="space-y-2"
    data-testid="space-members-loading"
  >
    <div className="flex min-h-[44px] items-center">
      <LineBar text="text-h3 font-semibold" className="w-36" />
    </div>
    <Bar className="h-[44px] w-full rounded-xl" />
    <Bar className="h-24 rounded-2xl" />
  </div>
);

/** What the members' half of the page shows: their posts, or the sessions
 *  they shared with everyone (Run27 call 11). Kept in the address, so Back
 *  from a session returns to the sessions. */
type MembersView = "posts" | "sessions";
const MEMBERS_VIEWS: { value: MembersView; label: string }[] = [
  { value: "posts", label: "Posts" },
  { value: "sessions", label: "Sessions" },
];

/** Posts one page reads, the first and each Load more. While the oldest
 *  post loaded is from this week and more wait, the count says "50+". */
const POSTS_PAGE_SIZE = 50;

/** One page of a space's posts, newest first, after `cursor` when given. */
function postsPage(spaceId: string, cursor: QueryDocumentSnapshot | null) {
  const posts = collection(db, "spaces", spaceId, "posts");
  return cursor
    ? query(
        posts,
        orderBy("createdAt", "desc"),
        startAfter(cursor),
        limit(POSTS_PAGE_SIZE)
      )
    : query(posts, orderBy("createdAt", "desc"), limit(POSTS_PAGE_SIZE));
}

export default function Space() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user } = useAuth();
  return (
    <SpaceContent
      key={`${user?.uid ?? ""}:${spaceId ?? ""}`}
      spaceId={spaceId}
    />
  );
}

function SpaceContent({ spaceId }: { spaceId: string | undefined }) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const def = spaceId ? spaceDef(spaceId) : undefined;
  const { joined, memberCount, busy, join, leave, restricted } =
    useSpaceMembership(spaceId);
  const { blocked, ready: blockedReady = true } = useBlockedUsers();
  const sessions = useRecentSessions();
  const [posts, setPosts] = useState<PostItem[] | null>(null);
  /* Where the next page starts: the last post document read. `hasMore` is
     whether the last page came back full. */
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /* Bumped by each first-page read, so a Load more that answers after the
     list was read again (a new post, a retry) cannot append to it. */
  const generation = useRef(0);
  /* SOC-P2g — comment sheet target + per-post optimistic count deltas
     (same grammar as likes; server owns the stored count). */
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [commentDeltas, setCommentDeltas] = useState<Record<string, number>>(
    {}
  );
  /* `attachLatest` starts the draft with the newest session attached: the
     empty space's "Share your last session" and the post-race hand-off. */
  const [composer, setComposer] = useState({
    open: false,
    attachLatest: false,
  });
  const openComposer = (attachLatest: boolean) => {
    haptic("light");
    setComposer({ open: true, attachLatest });
  };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  // A failed read is not an empty space: "No posts from members yet" is a
  // claim about the space.
  const [postsFailed, setPostsFailed] = useState(false);

  /* Races plan PR4 — `?compose=1` (the post-race share hand-off from
   * RunSummary) opens the composer as soon as membership allows, with the
   * race attached: it is the newest session. For a non-member the param
   * survives until they tap Join, then the composer opens — the intended
   * "join, then post" flow. Consumed once (replace) so back/refresh
   * doesn't re-open it. */
  const [searchParams, setSearchParams] = useSearchParams();
  const membersView: MembersView =
    searchParams.get("view") === "sessions" ? "sessions" : "posts";
  const showMembersView = (view: MembersView) => {
    const next = new URLSearchParams(searchParams);
    if (view === "sessions" || def?.kind === "race") next.set("view", view);
    else next.delete("view");
    setSearchParams(next, { replace: true });
  };
  const unit = useDistanceUnit();
  const spaceWeek = useSpaceWeek(def ? spaceId : undefined);
  const weekLine = spaceWeekLine(spaceWeek.week, unit);
  /* The hero's words, at the height they last had in this Space: the
     week's line and the plan group's are read after the name is drawn,
     and each adds a line under it. */
  const { measure: measureHeroWords, height: heroWordsHeight } =
    useRememberedHeight(def && spaceId ? `space-hero:${spaceId}` : null, {
      keepFor: user?.uid,
    });
  const composeRequested = searchParams.get("compose") === "1";
  const composeReady = composeRequested && joined === true;
  /* The composer opens during render, the moment the request can be
     honoured; only the URL clean-up, which talks to the router, is an
     effect. */
  const [composeWasReady, setComposeWasReady] = useState(false);
  if (composeReady !== composeWasReady) {
    setComposeWasReady(composeReady);
    if (composeReady) setComposer({ open: true, attachLatest: true });
  }
  useEffect(() => {
    if (!composeReady) return;
    const next = new URLSearchParams(searchParams);
    next.delete("compose");
    if (def?.kind === "race") next.set("view", "posts");
    setSearchParams(next, { replace: true });
  }, [composeReady, def?.kind, searchParams, setSearchParams]);

  useEffect(() => {
    if (!def || !spaceId) return;
    let cancelled = false;
    const mine = ++generation.current;
    (async () => {
      try {
        const snap = await getDocs(postsPage(spaceId, null));
        if (cancelled) return;
        // Offline, the read answers from this phone's cache instead of
        // failing, and an empty cache says nothing about the space.
        if (snap.empty && snap.metadata.fromCache)
          throw new Error("No posts cached on this device");
        if (mine !== generation.current) return;
        setPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PostItem));
        setCommentDeltas({});
        setCursor(snap.docs.at(-1) ?? null);
        setHasMore(snap.docs.length >= POSTS_PAGE_SIZE);
        setPostsFailed(false);
      } catch {
        // Posts already on screen stay; a first read that failed says so.
        if (!cancelled) setPostsFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [def, spaceId, reloadNonce]);

  /* Retired coach posts and blocked authors are dropped. Pinned Tropos
     Team notes sit above the members' posts rather than among them. Wait
     until the block list has loaded so a blocked author's post never
     flashes before being filtered out. */
  const visiblePosts = useMemo(
    () =>
      !blockedReady
        ? []
        : (posts ?? []).filter(
            (p) => isMemberFacing(p) && (!blocked || !blocked.has(p.authorId))
          ),
    [posts, blocked, blockedReady]
  );
  const pinnedPosts = visiblePosts.filter((p) => p.pinned);
  const memberPosts = visiblePosts.filter((p) => !p.pinned);

  /* SOC-P2c — viewer like state for the rendered posts (bounded batch
     read + optimistic toggle; counts stay server-owned). */
  const postIds = useMemo(() => visiblePosts.map((p) => p.id), [visiblePosts]);
  const spaceLikes = useSpacePostLikes(spaceId ?? "", postIds, reloadNonce);

  const isRace = def?.kind === "race";
  const photo = useMemo(
    () => (spaceId ? spaceEditorialImage(spaceId) : null),
    [spaceId]
  );

  /* RACE-EVENTS-REMOTE: the event header renders the RESOLVED event —
   * server overrides win over the bundled block, so a stale binary
   * still shows the current race day (and its Train CTA deep-links
   * carry the current date). */
  const overrides = useRaceEventOverrides();
  const resolvedEvent =
    def?.kind === "race" && def.event
      ? resolveRaceEvent(def, overrides)
      : undefined;

  /* Soc15 plan groups: on the race your own goal is bound to, while it is
     ahead, the hero says how many people on Tropos are training for it.
     Nobody else's view reads the count. */
  const planGroup = planGroupRace(
    profile?.raceGoal,
    overrides,
    localDateString()
  );
  const yourRaceAhead = !!def && planGroup?.def.id === def.id;
  const cohort = useRaceCohort(yourRaceAhead && def ? def.id : null);
  const planGroupLine = yourRaceAhead ? planGroupHeroLine(cohort.count) : null;
  /* A line of the hero is still being read. The words sit at the hero's
     foot, so a line landing under the name lifts the name; held at their
     last height with the name at the top, the line lands in room that is
     already there. */
  const heroLinesPending = spaceWeek.loading || cohort.loading;
  const heroHeld = heroLinesPending && heroWordsHeight !== null;

  const share = async () => {
    if (!def) return;
    haptic("light");
    const outcome = await shareSpace(def);
    if (outcome === "copied") toast.success("Link copied.");
    else if (outcome === "failed")
      toast.error("Couldn’t share the link. Try again.");
  };

  const handleRemoved = useCallback((postId: string) => {
    setPosts((prev) => prev?.filter((p) => p.id !== postId) ?? prev);
  }, []);

  const handleEdited = useCallback((postId: string, now: SpacePostEdited) => {
    setPosts(
      (prev) =>
        prev?.map((p) => (p.id === postId ? withEdit(p, now) : p)) ?? prev
    );
  }, []);
  const readPostsAgain = useCallback(() => setReloadNonce((n) => n + 1), []);

  const loadMore = async () => {
    if (!spaceId || !cursor || !hasMore || loadingMore) return;
    const mine = generation.current;
    setLoadingMore(true);
    try {
      const snap = await getDocs(postsPage(spaceId, cursor));
      if (mine !== generation.current) return;
      const next = snap.docs.map(
        (d) => ({ id: d.id, ...d.data() }) as PostItem
      );
      setPosts((prev) => {
        const seen = new Set((prev ?? []).map((p) => p.id));
        return [...(prev ?? []), ...next.filter((p) => !seen.has(p.id))];
      });
      setCursor(snap.docs.at(-1) ?? cursor);
      setHasMore(snap.docs.length >= POSTS_PAGE_SIZE);
    } catch {
      // The posts already shown stay, and the button stays to try again.
      toast.error("Couldn’t load more posts. Try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  if (!def) {
    return (
      <div className="px-4 pt-8">
        <EmptyState
          pageTitle
          icon={Users}
          headline="Space not found"
          sub="This space may have been merged or renamed."
          action={{ label: "Back to Together", href: "/social?tab=together" }}
        />
      </div>
    );
  }

  const accent = SPACE_ACCENT_HEX[def.accent];
  const Icon = ICON_MAP[def.icon] ?? Users;
  const week = countPostsThisWeek(visiblePosts, new Date(), {
    hasMore,
    oldest: posts?.[posts.length - 1],
  });
  const meta = spaceHeroMeta({
    memberCount,
    postsThisWeek: week.count,
    capped: week.capped,
  });

  // Keep the race tab in the URL so opening a session and coming back
  // restores the discussion. Compose links land on the discussion as well.
  const raceDiscussion =
    composeRequested ||
    searchParams.get("view") === "posts" ||
    membersView === "sessions";
  const renderPost = (post: PostItem) => (
    <div key={post.id} className="ds-cv-feed-item [--feed-gap:16px]">
      <SpacePostCard
        spaceId={def.id}
        postId={post.id}
        post={post}
        onRemoved={handleRemoved}
        onEdited={handleEdited}
        onStale={readPostsAgain}
        liked={spaceLikes.liked.has(post.id)}
        likeDelta={spaceLikes.deltas[post.id] ?? 0}
        onToggleLike={user ? () => spaceLikes.toggle(post.id) : undefined}
        commentDelta={commentDeltas[post.id] ?? 0}
        onOpenComments={user ? () => setCommentsFor(post.id) : undefined}
        // Pinned posts come under the Space's name, members' under theirs.
        headingLevel={post.pinned ? 2 : 3}
      />
    </div>
  );

  const heroWords = (
    <div
      ref={heroLinesPending ? undefined : measureHeroWords}
      className="flex flex-wrap items-end gap-x-3 gap-y-2 pt-6 [&_button]:pointer-events-auto"
      style={heroHeld ? { minHeight: heroWordsHeight } : undefined}
    >
      <div
        className={cn(
          "@container min-w-[min(100%,10em)] flex-1",
          heroHeld && "self-start"
        )}
      >
        <HeroTitle as="h1" title={def.name} />
        {resolvedEvent && (
          <p className="mt-2 text-sm font-semibold text-white">
            {raceDistanceLabel(resolvedEvent)} · {resolvedEvent.city}{" "}
            {resolvedEvent.countryFlag}
          </p>
        )}
        <p
          className={cn(
            "text-sm font-medium text-white",
            resolvedEvent ? "mt-0.5" : "mt-2"
          )}
        >
          {meta}
        </p>
        {/* The Space's week, in figures that name no one (Run27
                call 11). Only once enough members trained. */}
        {weekLine && (
          <p
            className="mt-0.5 text-sm font-semibold text-white"
            data-testid="space-week"
          >
            {weekLine}
          </p>
        )}
        {/* Your plan group: the people training for your race. */}
        {planGroupLine && (
          <p
            className="mt-0.5 text-sm font-semibold text-white"
            data-testid="plan-group-hero"
          >
            {planGroupLine}
          </p>
        )}
      </div>
      {/* Join is a generic action, so it is neutral (DS4 call 1). On a
              race's space the race's own "Train for this race" is the
              page's one filled button, so Join there is the quiet chip
              Joined is drawn as. */}
      {joined === false && (
        <Button
          variant={isRace ? "ghost" : "neutral"}
          className={cn("rounded-full px-5 shrink-0", isRace && PHOTO_CHIP)}
          style={isRace ? { background: THEME.scrim } : undefined}
          loading={busy}
          onClick={join}
        >
          Join
        </Button>
      )}
      {joined === true && (
        <Button
          variant="ghost"
          className={cn("shrink-0 rounded-full px-4", PHOTO_CHIP)}
          style={{ background: THEME.scrim }}
          leftIcon={<Check className="size-4" />}
          aria-label={`Joined. Leave ${def.name}`}
          aria-haspopup="dialog"
          disabled={busy}
          onClick={() => {
            haptic("light");
            setConfirmLeave(true);
          }}
        >
          Joined
        </Button>
      )}
    </div>
  );
  return (
    <div className="pb-6">
      {/* Back and Share sit over the Space's photograph. */}
      <div className="flex items-center justify-between">
        <MapDisc
          icon={ChevronLeft}
          onClick={() => {
            haptic("light");
            goBackOr(navigate, "/social");
          }}
          aria-label="Back"
          data-testid="space-back"
        />
        <MapDisc
          icon={Share}
          onClick={() => void share()}
          aria-label={`Share ${def.name}`}
          data-testid="space-share"
        />
      </div>
      {resolvedEvent ? (
        <RaceTicket event={resolvedEvent} photo={photo}>
          {heroWords}
        </RaceTicket>
      ) : (
        <PhotoHeroFrame
          photo={photo}
          short
          preview={
            photo ? undefined : (
              <Icon
                size={140}
                className="absolute -right-4 -bottom-8 -rotate-10 opacity-20"
                style={{ color: accent }}
                aria-hidden
              />
            )
          }
        >
          {heroWords}
        </PhotoHeroFrame>
      )}

      <div
        className={cn(
          "space-y-4",
          resolvedEvent ? "pt-4 race-ticket-details" : "pt-6"
        )}
      >
        {resolvedEvent && (
          <SegmentedControl
            ariaLabel="Race space"
            options={[
              { value: "race", label: "Race day" },
              { value: "discussion", label: "Discussion" },
            ]}
            value={raceDiscussion ? "discussion" : "race"}
            onChange={(value) => {
              haptic("light");
              if (value === "discussion") showMembersView("posts");
              else {
                const next = new URLSearchParams(searchParams);
                next.delete("view");
                next.delete("compose");
                setSearchParams(next, { replace: true });
              }
            }}
          />
        )}
        {(!resolvedEvent || raceDiscussion) && (
          <p className="text-sm text-muted-foreground">{def.tagline}</p>
        )}

        {/* A restricted account can read a Space and leave it, but not
            join, post or comment (S4e). */}
        {restricted && <RestrictedNotice />}

        {def.kind === "race" && resolvedEvent && (
          <div hidden={raceDiscussion} className="space-y-4">
            <RaceEventHeader
              spaceId={def.id}
              name={def.name}
              event={resolvedEvent}
            />
            {/* SOC-P2f — opt-in public race identity; renders only when
                this space is bound to the viewer's own race goal. */}
            <RaceIdentityToggle spaceId={def.id} />
          </div>
        )}

        {(!resolvedEvent || raceDiscussion) &&
          ((posts === null && !postsFailed) || !blockedReady ? (
            MEMBERS_PLACEHOLDER
          ) : (
            <>
              {pinnedPosts.map(renderPost)}

              <section className="space-y-2">
                <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2">
                  <SectionHeading>From members</SectionHeading>
                  {membersView === "posts" &&
                    joined === true &&
                    memberPosts.length > 0 && (
                      <Button
                        variant="secondary"
                        className="rounded-full"
                        leftIcon={<PenLine className="size-4" />}
                        onClick={() => openComposer(false)}
                      >
                        Write a post
                      </Button>
                    )}
                </div>
                <SegmentedControl
                  ariaLabel="Members’ posts or sessions"
                  size="sm"
                  options={MEMBERS_VIEWS}
                  value={membersView}
                  onChange={(view) => {
                    haptic("light");
                    showMembersView(view);
                  }}
                />
                {membersView === "sessions" ? (
                  <SectionErrorBoundary sectionName="space-sessions">
                    <Suspense fallback={SESSIONS_PLACEHOLDER}>
                      <SpaceSessionList
                        spaceId={def.id}
                        accent={accent}
                        followAuthor={!restricted}
                      />
                    </Suspense>
                  </SectionErrorBoundary>
                ) : posts === null && postsFailed ? (
                  <ErrorState
                    title="Couldn’t load posts"
                    description="Check your connection and try again."
                    retry={{
                      onClick: () => {
                        setPostsFailed(false);
                        setReloadNonce((n) => n + 1);
                      },
                    }}
                  />
                ) : memberPosts.length === 0 && !hasMore ? (
                  <EmptyState
                    icon={MessagesSquare}
                    headline="No posts from members yet"
                    sub={
                      joined === true
                        ? "Share a session, ask a question, or say what you’re training for."
                        : joined === false
                          ? "Join to post here."
                          : undefined
                    }
                    accent={accent}
                    compact
                    // A visitor's one action is Join, at the top of the page.
                    action={
                      joined !== true
                        ? undefined
                        : sessions.length > 0
                          ? {
                              label: "Share your last session",
                              onClick: () => openComposer(true),
                            }
                          : {
                              label: "Write a post",
                              onClick: () => openComposer(false),
                            }
                    }
                  />
                ) : (
                  memberPosts.map(renderPost)
                )}
                {membersView === "posts" && posts !== null && hasMore && (
                  <Button
                    variant="ghost"
                    fullWidth
                    loading={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    Load more posts
                  </Button>
                )}
              </section>
            </>
          ))}
      </div>

      <ConfirmDialog
        open={confirmLeave}
        title={`Leave ${def.name}?`}
        description="You can join again at any time. Your posts stay in the space."
        confirmLabel="Leave"
        destructive
        onConfirm={() => {
          setConfirmLeave(false);
          void leave();
        }}
        onCancel={() => setConfirmLeave(false)}
      />

      {commentsFor && (
        <SpaceCommentSheet
          spaceId={def.id}
          postId={commentsFor}
          postAuthorId={posts?.find((p) => p.id === commentsFor)?.authorId}
          open
          onOpenChange={(o) => {
            if (!o) setCommentsFor(null);
          }}
          // The count the post's card shows, as the feed's sheet takes it.
          commentCount={
            (posts?.find((p) => p.id === commentsFor)?.commentCount ?? 0) +
            (commentDeltas[commentsFor] ?? 0)
          }
          onCountChange={(delta) =>
            setCommentDeltas((prev) => ({
              ...prev,
              [commentsFor]: (prev[commentsFor] ?? 0) + delta,
            }))
          }
        />
      )}

      {composer.open && (
        <SpacePostComposer
          spaceId={def.id}
          open
          onOpenChange={(open) => setComposer((c) => ({ ...c, open }))}
          onPosted={() => setReloadNonce((n) => n + 1)}
          sessions={sessions}
          attachLatest={composer.attachLatest}
        />
      )}
    </div>
  );
}
