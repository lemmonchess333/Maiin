import { BLOCK_DIALOG_DESCRIPTION } from "@/lib/blockCopy";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  useLocation,
  useParams,
  useNavigate,
  useSearchParams,
  Link,
} from "react-router-dom";
import { blockUser, unblockUser } from "../lib/socialApi";
import { useBlockedUsers } from "../hooks/useBlockedUsers";
import { useUid } from "../lib/auth";
import FollowButton from "../components/social/FollowButton";
import FollowRequestBanner from "../components/social/FollowRequestBanner";
import TrainingForChip from "@/features/spaces/TrainingForChip";
import ActivityCard from "../components/social/ActivityCard";
import SharedTraining from "../components/social/SharedTraining";
import { ActivityCardSkeleton, Skeleton } from "../components/LoadingSkeleton";
import { Button } from "../components/ui/Button";
import { buttonClasses } from "../components/ui/buttonClasses";
import { BackButton } from "../components/ui/BackButton";
import { IconButton } from "../components/ui/IconButton";
import SectionHeading from "../components/ui/SectionHeading";
import SportMark from "../components/ui/SportMark";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import BadgeShelf from "../features/streaks/BadgeShelf";
import { BADGES_ALL, BADGES_PARAM } from "@/lib/badgeShelfLink";
import {
  MoreHorizontal,
  Ban,
  Flag,
  Trophy,
  UserX,
  Users,
  WifiOff,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { goBackOr } from "@/lib/backNavigation";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import Avatar from "../components/Avatar";
import ReportModal from "../components/social/ReportModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { distanceValue, paceMinSec } from "@/lib/runLabels";
import { distanceUnitLabel, paceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftVolumeIn } from "@/lib/liftLoad";
import { useUserProfileData } from "@/hooks/useUserProfileData";
import { useMenuButton } from "@/hooks/useMenuButton";
import {
  profileSharedHighlights,
  profileSportIdentity,
} from "@/lib/profileDossier";

/**
 * /user/:uid — a person's profile.
 *
 * Keyed by the (viewer, profile) pair: one profile's session card links to
 * another person, and with the page left mounted across that change the
 * last profile's name and numbers showed while the next one loaded.
 */
export default function UserProfile() {
  const { uid } = useParams<{ uid: string }>();
  const viewerUid = useUid();
  if (!uid) return null;
  return (
    <ProfilePage
      key={`${viewerUid ?? ""}:${uid}`}
      uid={uid}
      viewerUid={viewerUid}
    />
  );
}

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

/**
 * A follow count in its line, or its place while it is being read.
 *
 * The line is drawn from the start, links and words, with only its two
 * figures still to come, so the count arriving changes a number and moves
 * nothing. A bar in the line's place cannot do that: your own line is
 * 44 px tall (each count is a link to its list) and anyone else's is one
 * line of text, and a bar the wrong height grows the header when the
 * counts land and drops everything under it.
 *
 * The place is two figure spaces in the figure's own type: as wide as a
 * two-digit count and as tall as the line, at any text size, with nothing
 * in it for a reader or a search of the page to take for a number.
 */
function FollowFigure({ value }: { value: number | null }) {
  if (value === null)
    return (
      <span
        aria-hidden="true"
        className="ds-skeleton rounded bg-muted font-mono font-semibold dark:bg-muted/60"
      >
        {"\u2007\u2007"}
      </span>
    );
  return (
    <span className="font-semibold text-foreground">
      {value.toLocaleString()}
    </span>
  );
}

/** "follower" for one, "followers" for any other count and while the
 *  count is not known yet. */
function followersWord(n: number | null) {
  return n === null ? "followers" : plural(n, "follower", "followers");
}

/* The same words for a profile that is gone and one whose owner blocked
   the reader, so the page never tells anyone they were blocked (S4,
   Polish3 call 1). Reference apps answer a block the way they answer a
   missing page. */
function ProfileUnavailable({ back }: { back: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      {back}
      <EmptyState
        pageTitle
        icon={UserX}
        headline="This profile isn’t available"
        sub="The account may have been deleted, or the link is out of date."
        action={{
          label: "Go back",
          onClick: () => {
            haptic("light");
            goBackOr(navigate, "/social");
          },
          variant: "secondary",
        }}
      />
    </div>
  );
}

function ProfileBack() {
  const navigate = useNavigate();
  return (
    <BackButton
      round
      aria-label="Back"
      onClick={() => {
        haptic("light");
        goBackOr(navigate, "/social");
      }}
    />
  );
}

/** The profile's own boxes while it is read, with the way back already
 *  there. It was a spinner alone on an empty page, with no way off it if
 *  the read never came. */
function ProfileLoading() {
  return (
    <div className="space-y-4">
      <ProfileBack />
      <div role="status" aria-label="Loading profile" className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Skeleton className="size-[84px] shrink-0 rounded-full" />
          <div className="min-w-[min(100%,10rem)] flex-1 space-y-2">
            <Skeleton className="h-6 w-3/5" stagger={1} />
            <Skeleton className="h-4 w-4/5" stagger={1} />
          </div>
        </div>
        <Skeleton className="h-[320px] w-full rounded-2xl" stagger={2} />
        <ActivityCardSkeleton stagger={3} />
      </div>
    </div>
  );
}

/**
 * Blocking hides each person from the other. A profile whose owner blocked
 * the reader is not read at all: nothing from it (name, photo, badges, the
 * race chip, sessions) reaches the page, and the rules refuse its public
 * projection besides. Waits for both block lists, so a blocker's profile
 * cannot show while they load.
 */
function ProfilePage({
  uid,
  viewerUid,
}: {
  uid: string;
  viewerUid: string | null;
}) {
  const { blockedYou, ready } = useBlockedUsers();
  const isOwnProfile = viewerUid === uid;
  if (!isOwnProfile && !ready) {
    return <ProfileLoading />;
  }
  if (!isOwnProfile && blockedYou.has(uid)) {
    return <ProfileUnavailable back={<ProfileBack />} />;
  }
  return <ProfileContent uid={uid} viewerUid={viewerUid} />;
}

function ProfileContent({
  uid,
  viewerUid,
}: {
  uid: string;
  viewerUid: string | null;
}) {
  const location = useLocation();
  const unit = useDistanceUnit();
  // Lift18: their top lift's volume, stored in kg, in the reader's unit.
  const liftUnit = useLiftUnit();
  const navigate = useNavigate();
  const isOwnProfile = viewerUid === uid;
  const {
    status,
    identity,
    trainingForSpaceId,
    followers,
    followingCount,
    countsFailed,
    badges,
    badgesFailed,
    badgesReady,
    posts,
    postsLoading,
    postsFailed,
    weekPosts,
    weeksLoading,
    weeksFailed,
    retry,
    adjustFollowers,
    recountFollowers,
    adjustFollowing,
  } = useUserProfileData(uid, viewerUid);
  const sportIdentity = useMemo(() => profileSportIdentity(posts), [posts]);
  const highlights = useMemo(() => profileSharedHighlights(posts), [posts]);
  const [sessionFilter, setSessionFilter] = useState<"all" | "lifts" | "runs">(
    "all"
  );
  const filteredPosts = useMemo(() => {
    if (sessionFilter === "all") return posts;
    return posts.filter((item) =>
      sessionFilter === "lifts" ? item.type === "workout" : item.type === "run"
    );
  }, [posts, sessionFilter]);
  /* `?badges=all`: your own profile with the whole badge collection
     open. In the address so the streak page's "See your badges" lands
     on it, and a refresh keeps it. A replace: opening a fold is not a
     place to go back to. */
  const [searchParams, setSearchParams] = useSearchParams();
  const badgesOpen =
    isOwnProfile && searchParams.get(BADGES_PARAM) === BADGES_ALL;
  const setBadgesOpen = useCallback(
    (open: boolean) => {
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          if (open) updated.set(BADGES_PARAM, BADGES_ALL);
          else updated.delete(BADGES_PARAM);
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const {
    open: menuOpen,
    close: closeMenu,
    choose: chooseFromMenu,
    buttonProps: menuButtonProps,
    menuProps,
    itemProps: menuItemProps,
  } = useMenuButton();
  const [showReport, setShowReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const { youBlocked, addBlocked, removeBlocked } = useBlockedUsers();
  const youBlockedThem = !isOwnProfile && youBlocked.has(uid);

  const back = <ProfileBack />;

  if (status === "loading") {
    return <ProfileLoading />;
  }

  /* A profile with nothing behind it used to spin forever: the page
     waited for a profile document that was never coming. A failed read
     is not the same thing, so it offers a retry rather than saying the
     profile is gone. */
  if (status === "error") {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState
          pageTitle
          icon={WifiOff}
          headline="Couldn’t load this profile"
          sub="Check your connection and try again."
          action={{ label: "Try again", onClick: retry }}
        />
      </div>
    );
  }
  if (status === "missing" || !identity) {
    return <ProfileUnavailable back={back} />;
  }

  const name = identity.displayName;
  const countsLoading = followers === null || followingCount === null;

  const handleBlock = async () => {
    if (!viewerUid) return;
    try {
      await blockUser(viewerUid, uid);
      addBlocked(uid);
      haptic("heavy");
      toast.success(`Blocked ${name}`);
      goBackOr(navigate, "/social");
    } catch {
      haptic("error");
      toast.error("Couldn’t block user. Try again.");
    }
  };

  /* The rules refuse a follow across a block, so a Follow button here
     would only fail. Unblocking is the way back to following. */
  const handleUnblock = async () => {
    if (!viewerUid) return;
    try {
      await unblockUser(viewerUid, uid);
      removeBlocked(uid);
      haptic("success");
      toast.success(`Unblocked ${name}`);
    } catch {
      haptic("error");
      toast.error("Couldn’t unblock. Try again.");
    }
  };

  const showHybridRing = !youBlockedThem && !postsLoading && !postsFailed;
  /* The theme's own violet and coral, so the ring is the page's colour in
     light as well as in dark. */
  const avatarRing = !showHybridRing
    ? null
    : sportIdentity === "hybrid"
      ? "bg-[conic-gradient(from_180deg,hsl(var(--lifting))_0deg_180deg,hsl(var(--running))_180deg_360deg)]"
      : sportIdentity === "lifting"
        ? "bg-lifting"
        : sportIdentity === "running"
          ? "bg-running"
          : null;

  /* The menu, level with the way back: report and block are about the
     person, not about following them. */
  const menu = !isOwnProfile && (
    <div className="relative">
      {/* A menu button (`useMenuButton`): it says it opens a menu, the menu
          takes focus and arrow keys, and Escape puts focus back here. A tap
          outside closes it, on a backdrop that is not a control of its own,
          since a screen-sized "Close menu" button would be a stop for every
          reader and every Tab. */}
      <IconButton
        aria-label="More options"
        {...menuButtonProps}
        icon={<MoreHorizontal className="size-[21px]" />}
        className="bg-card chip-edge hover:bg-muted"
      />
      {menuOpen && (
        <>
          <div
            className="fixed inset-0 z-10"
            aria-hidden="true"
            onClick={closeMenu}
          />
          <div
            {...menuProps}
            className="absolute right-0 top-full mt-1 z-20 w-44 origin-top-right overflow-hidden rounded-xl border border-transparent dark:border-border/50 bg-card elevated-shadow transition-[opacity,transform] duration-150 ease-out starting:opacity-0 starting:[transform:scale(0.96)]"
          >
            <button
              type="button"
              {...menuItemProps}
              onClick={chooseFromMenu(() => setShowReport(true))}
              className="w-full min-h-11 flex items-center gap-2 px-3 py-2.5 text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
            >
              <Flag className="size-4" />
              Report user
            </button>
            {!youBlockedThem && (
              <button
                type="button"
                {...menuItemProps}
                onClick={chooseFromMenu(() => setShowBlockConfirm(true))}
                className="w-full min-h-11 flex items-center gap-2 px-3 py-2.5 text-sm text-destructive-strong hover:bg-destructive/10 focus-visible:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
              >
                <Ban className="size-4" />
                Block user
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="mb-4 flex items-center justify-between">
        {back}
        {menu}
      </div>

      {/* Who they are, on the page itself. The ring round the photo is what
          they train, half and half for both, with a very soft light of the
          same colours behind it (owner, 26 December 2026, §14bb). */}
      <header className="space-y-3" data-testid="profile-hero">
        <div className="flex flex-wrap items-center gap-4">
          {/* No photo, ring or light for someone you blocked. */}
          <div
            data-testid="profile-avatar-ring"
            data-sport-identity={showHybridRing ? sportIdentity : "none"}
            className="relative shrink-0"
          >
            {avatarRing && (
              <span
                aria-hidden="true"
                className="profile-light"
                data-sport={sportIdentity}
              />
            )}
            <div
              className={cn(
                "relative rounded-full p-[3px]",
                avatarRing ?? (!youBlockedThem && "bg-border")
              )}
            >
              <div className="rounded-full bg-background p-[3px]">
                <Avatar
                  photoURL={youBlockedThem ? null : identity.photoURL}
                  displayName={name}
                  size="xl"
                  className="size-[72px] text-2xl"
                />
              </div>
            </div>
          </div>
          <div className="min-w-[min(100%,10rem)] flex-1">
            {/* Two lines, then an ellipsis: the name is how a reader knows
                whose profile this is, and one line cut a long one to
                "Christopher Ale…" at 320px. */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <h1
                dir="auto"
                className="min-w-0 max-w-full grow basis-[min-content] text-left text-h2 font-extrabold line-clamp-2 break-words"
              >
                {name}
              </h1>
              {isOwnProfile ? (
                <Link
                  to="/settings/profile"
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Edit profile
                </Link>
              ) : youBlockedThem ? (
                <Button
                  variant="secondary"
                  onClick={() => void handleUnblock()}
                >
                  Unblock
                </Button>
              ) : (
                <FollowButton
                  targetUid={uid}
                  className="w-auto min-w-24 rounded-full px-3 text-sm font-semibold dark:data-engaged:text-foreground"
                  onFollowChange={(now, before) => {
                    // A request is not a follower yet, and one they had
                    // accepted already may be in the count.
                    if (now === "following" && before === "requested")
                      recountFollowers();
                    else if (now === "following") adjustFollowers(1);
                    else if (before === "following") adjustFollowers(-1);
                  }}
                />
              )}
            </div>
            {countsFailed ? (
              <p className="mt-1 text-small text-muted-foreground">
                Couldn’t load follower counts.
              </p>
            ) : isOwnProfile ? (
              /* Your own counts open your lists (Mob2 call 7). Anyone
                 else's stay plain text: their lists are theirs. While the
                 counts are read the line is already here, with a place
                 for each figure (`FollowFigure`). */
              <p
                aria-busy={countsLoading || undefined}
                className="mt-1 flex flex-wrap items-center gap-x-1 text-small text-muted-foreground"
              >
                <Link
                  to="/followers"
                  className="inline-flex min-h-[44px] items-center hover:text-foreground"
                >
                  <span>
                    <FollowFigure value={followers} />{" "}
                    {followersWord(followers)}
                  </span>
                </Link>
                <span aria-hidden="true"> · </span>
                <Link
                  to="/following"
                  className="inline-flex min-h-[44px] items-center hover:text-foreground"
                >
                  <span>
                    <FollowFigure value={followingCount} /> following
                  </span>
                </Link>
              </p>
            ) : (
              <p
                aria-busy={countsLoading || undefined}
                className="mt-1 text-small text-muted-foreground"
              >
                <FollowFigure value={followers} /> {followersWord(followers)}
                <span aria-hidden="true"> · </span>
                <FollowFigure value={followingCount} /> following
              </p>
            )}
          </div>
        </div>

        {/* The race chip under the header row, across the page. Hidden while
            empty: the chip shows nothing for a race that has passed. */}
        {trainingForSpaceId && !youBlockedThem && (
          <div className="empty:hidden">
            <TrainingForChip spaceId={trainingForSpaceId} />
          </div>
        )}

        {!isOwnProfile && (
          <FollowRequestBanner
            requesterUid={uid}
            name={name}
            onAccepted={() => adjustFollowing(1)}
          />
        )}
      </header>

      {/* Someone you blocked: the name and the way back, and nothing
          they have shared, so the promise in the Block dialog holds. */}
      {youBlockedThem ? (
        <EmptyState
          icon={Ban}
          headline={`You blocked ${name}`}
          sub="Their sessions and badges stay hidden until you unblock them."
        />
      ) : (
        <>
          {/* Twelve weeks of what they shared: all a profile can read, and
              the words say so. */}
          <SharedTraining
            posts={weekPosts}
            loading={weeksLoading}
            failed={weeksFailed}
            // The sessions' own "Try again" below reads both.
            onRetry={postsFailed ? undefined : retry}
            from={location.pathname}
          />

          {/* One calm milestone shelf: recent badges (and on your own profile,
              "See all" opens the full collection in place). */}
          <BadgeShelf
            badges={badges}
            failed={badgesFailed}
            ready={badgesReady}
            isOwn={isOwnProfile}
            open={badgesOpen}
            onToggle={setBadgesOpen}
            // The weeks above change height when they arrive.
            settled={!weeksLoading}
          />

          {/* Standout shared highlights (2-up sport cards). */}
          {!postsLoading &&
            !postsFailed &&
            (highlights.run || highlights.lift) && (
              <section
                aria-labelledby="profile-highlights"
                data-testid="profile-highlights"
                className="@container space-y-3"
              >
                <SectionHeading id="profile-highlights">
                  Shared highlights
                </SectionHeading>
                <div
                  className={cn(
                    "grid gap-2.5",
                    highlights.run && highlights.lift
                      ? "grid-cols-2 @max-[16rem]:grid-cols-1"
                      : "grid-cols-1"
                  )}
                >
                  {highlights.run && (
                    <Link
                      to={`/activity/${encodeURIComponent(highlights.run.postId)}`}
                      state={{ from: location.pathname }}
                      className="rounded-2xl bg-card surface-flat border border-transparent dark:border-border/50 p-4 space-y-2 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                          <SportMark kind="run" size={11} />
                          Longest run
                        </span>
                        {highlights.run.hasPr && (
                          <Trophy
                            className="size-4 shrink-0 text-achievement"
                            aria-label="Personal best"
                          />
                        )}
                      </div>
                      <p className="text-h2 font-extrabold font-figure leading-none text-foreground">
                        {distanceValue(highlights.run.distanceM, unit, 1)}{" "}
                        <span className="font-sans text-sm font-medium text-muted-foreground">
                          {distanceUnitLabel(unit)}
                        </span>
                      </p>
                      {highlights.run.avgPaceSecPerKm && (
                        <p className="text-sm text-muted-foreground">
                          {paceMinSec(highlights.run.avgPaceSecPerKm, unit)}{" "}
                          {paceUnitLabel(unit)}
                        </p>
                      )}
                    </Link>
                  )}
                  {highlights.lift && (
                    <Link
                      to={`/activity/${encodeURIComponent(highlights.lift.postId)}`}
                      state={{ from: location.pathname }}
                      className="rounded-2xl bg-card surface-flat border border-transparent dark:border-border/50 p-4 space-y-2 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                          <SportMark kind="lift" size={12} />
                          Top lift
                        </span>
                        {highlights.lift.prCount > 0 && (
                          <Trophy
                            className="size-4 shrink-0 text-achievement"
                            aria-label="Personal best"
                          />
                        )}
                      </div>
                      {(() => {
                        const vol = liftVolumeIn(
                          highlights.lift.volumeKg,
                          liftUnit
                        );
                        const [val, u] =
                          liftUnit === "lbs"
                            ? vol >= 1000
                              ? [`${(vol / 1000).toFixed(1)}k`, "lb"]
                              : [String(Math.round(vol)), "lb"]
                            : highlights.lift.volumeKg >= 1000
                              ? [
                                  (highlights.lift.volumeKg / 1000).toFixed(1),
                                  "t",
                                ]
                              : [
                                  String(Math.round(highlights.lift.volumeKg)),
                                  "kg",
                                ];
                        return (
                          <p className="text-h2 font-extrabold font-figure leading-none text-foreground">
                            {val}{" "}
                            <span className="font-sans text-sm font-medium text-muted-foreground">
                              {u}
                            </span>
                          </p>
                        );
                      })()}
                      {highlights.lift.title && (
                        <p className="truncate text-sm text-muted-foreground">
                          {highlights.lift.title}
                        </p>
                      )}
                    </Link>
                  )}
                </div>
              </section>
            )}

          <section className="space-y-2" aria-labelledby="profile-sessions">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionHeading id="profile-sessions">
                Recent sessions
              </SectionHeading>
              {!postsLoading && !postsFailed && sportIdentity === "hybrid" && (
                <SegmentedControl
                  ariaLabel="Filter recent sessions"
                  size="sm"
                  className="min-w-[min(100%,10.5rem)]"
                  value={sessionFilter}
                  onChange={(v) =>
                    setSessionFilter(v as "all" | "lifts" | "runs")
                  }
                  options={[
                    { value: "all", label: "All" },
                    { value: "lifts", label: "Lifts" },
                    { value: "runs", label: "Runs" },
                  ]}
                />
              )}
            </div>
            {postsLoading ? (
              <>
                <ActivityCardSkeleton />
                <ActivityCardSkeleton stagger={1} />
              </>
            ) : postsFailed ? (
              <ErrorState
                title="Couldn’t load sessions"
                description="Check your connection and try again."
                retry={{ onClick: retry }}
              />
            ) : filteredPosts.length > 0 ? (
              filteredPosts.map((item) => (
                <div key={item.id} className="ds-cv-feed-item [--feed-gap:8px]">
                  <ActivityCard
                    feedItem={item}
                    onDeleted={retry}
                    headingLevel={3}
                  />
                </div>
              ))
            ) : /* What comes here, and no second "nothing yet": the weeks above
                 have just said that. */
            isOwnProfile ? (
              <EmptyState
                icon={Users}
                headline="Share a session and it shows here"
                action={{ label: "Start a workout", href: "/program" }}
              />
            ) : (
              <EmptyState
                icon={Users}
                headline={`When ${name} shares a session, it shows here`}
              />
            )}
          </section>
        </>
      )}

      {showReport && (
        <ReportModal
          targetType="user"
          targetId={uid}
          targetAuthorUid={uid}
          onClose={() => setShowReport(false)}
        />
      )}

      <ConfirmDialog
        open={showBlockConfirm}
        title={`Block ${name}?`}
        description={BLOCK_DIALOG_DESCRIPTION}
        confirmLabel="Block"
        destructive
        onConfirm={() => {
          setShowBlockConfirm(false);
          handleBlock();
        }}
        onCancel={() => setShowBlockConfirm(false)}
      />
    </div>
  );
}
