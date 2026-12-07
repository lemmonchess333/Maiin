import { BLOCK_DIALOG_DESCRIPTION } from "@/lib/blockCopy";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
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
import { ActivityCardSkeleton, Skeleton } from "../components/LoadingSkeleton";
import { Button } from "../components/ui/Button";
import { buttonClasses } from "../components/ui/buttonClasses";
import { IconButton } from "../components/ui/IconButton";
import Card from "../components/ui/Card";
import SectionHeading from "../components/ui/SectionHeading";
import SectionLabel from "../components/ui/SectionLabel";
import StatFigure from "../components/ui/StatFigure";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import BadgeShelf from "../features/streaks/BadgeShelf";
import { BADGES_ALL, BADGES_PARAM } from "@/lib/badgeShelfLink";
import TrophyCase from "@/features/challenges/TrophyCase";
import {
  Flame,
  MoreHorizontal,
  Ban,
  Flag,
  ChevronLeft,
  UserX,
  Users,
  WifiOff,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import Avatar from "../components/Avatar";
import ReportModal from "../components/social/ReportModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { Spinner } from "../components/ui/Spinner";
import { distanceValue } from "@/lib/runLabels";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { useUserProfileData } from "@/hooks/useUserProfileData";
import { useMenuButton } from "@/hooks/useMenuButton";
import { profileWeek } from "@/lib/profileWeek";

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
        className="ds-skeleton rounded bg-muted font-mono font-semibold tabular-nums dark:bg-muted/60"
      >
        {"\u2007\u2007"}
      </span>
    );
  return (
    <span className="font-mono tabular-nums font-semibold text-foreground">
      {value.toLocaleString()}
    </span>
  );
}

/** The week card's three figures, side by side, and one under the other
 *  on a card too narrow for three. */
const WEEK_FIGURES =
  "mt-3 grid grid-cols-3 divide-x divide-border/60 @max-[18rem]:grid-cols-1 @max-[18rem]:gap-y-3 @max-[18rem]:divide-x-0";

/**
 * The week card's words when it has no figures to show: nothing shared
 * yet, or a week that could not be read.
 *
 * The card is as tall with words as with figures. Its placeholder is the
 * figures' shape, so a card that shrinks to one line of words when the
 * sessions are read pulls the badges and posts under it up the page.
 * The words stand over the figures' own box, drawn with nothing in it:
 * the same grid and the same two lines of type, so it is the figures'
 * height at any width and text size.
 */
function WeekWords({ children }: { children: ReactNode }) {
  return (
    <div className="grid">
      <p className="col-start-1 row-start-1 mt-2 text-small text-muted-foreground">
        {children}
      </p>
      <WeekFiguresBox />
    </div>
  );
}

/** The figures' box with nothing in it, for what stands in their place
 *  to share a grid cell with: unseen, unread, and exactly their height. */
function WeekFiguresBox() {
  return (
    <div
      aria-hidden="true"
      className={cn(WEEK_FIGURES, "invisible col-start-1 row-start-1")}
    >
      {[0, 1, 2].map((i) => (
        <StatFigure key={i} value={"\u00a0"} unit={"\u00a0"} />
      ))}
    </div>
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
        icon={UserX}
        headline="This profile isn’t available"
        sub="The account may have been deleted, or the link is out of date."
        action={{
          label: "Go back",
          onClick: () => navigate(-1),
          variant: "secondary",
        }}
      />
    </div>
  );
}

function BackButton() {
  const navigate = useNavigate();
  return (
    <Button
      onClick={() => navigate(-1)}
      variant="ghost"
      size="sm"
      leftIcon={<ChevronLeft className="size-4" />}
      className="-ml-2 text-muted-foreground hover:text-foreground"
    >
      Back
    </Button>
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
    return (
      <div className="p-6 flex items-center justify-center">
        <Spinner size="md" variant="muted" label="Loading profile" />
      </div>
    );
  }
  if (!isOwnProfile && blockedYou.has(uid)) {
    return <ProfileUnavailable back={<BackButton />} />;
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
  const unit = useDistanceUnit();
  // Lift18: their week's volume, stored in kg, in the reader's unit.
  const liftUnit = useLiftUnit();
  const navigate = useNavigate();
  const isOwnProfile = viewerUid === uid;
  const {
    status,
    identity,
    streak,
    trainingForSpaceId,
    followers,
    followingCount,
    countsFailed,
    badges,
    badgesFailed,
    badgesReady,
    medals,
    posts,
    postsLoading,
    postsFailed,
    retry,
    adjustFollowers,
    adjustFollowing,
  } = useUserProfileData(uid, viewerUid);
  const week = useMemo(() => profileWeek(posts), [posts]);
  /* `?badges=all`: your own profile with the whole badge collection
     open. In the address so the streak sheet's "See your badges" and a
     saved link to the old Analytics tab land on it, and a refresh keeps
     it. A replace: opening a fold is not a place to go back to. */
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

  const back = <BackButton />;

  if (status === "loading") {
    return (
      <div className="p-6 flex items-center justify-center">
        <Spinner size="md" variant="muted" label="Loading profile" />
      </div>
    );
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
      toast.success(`Blocked ${name}`);
      navigate(-1);
    } catch {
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
      toast.success(`Unblocked ${name}`);
    } catch {
      toast.error("Couldn’t unblock. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      {back}

      <div className="flex items-center gap-4">
        {/* No photo for someone you blocked, as BlockAwareAvatar does
            everywhere else. */}
        <Avatar
          photoURL={youBlockedThem ? null : identity.photoURL}
          displayName={name}
          size="xl"
          className="size-16 text-2xl"
        />
        <div className="min-w-0 flex-1">
          {/* Two lines, then an ellipsis: the name is how a reader knows
              whose profile this is, and one line cut a long one to
              "Christopher Ale…" at 320px. */}
          <h1
            dir="auto"
            className="text-left text-h2 font-extrabold leading-tight tracking-tight line-clamp-2 break-words"
          >
            {name}
          </h1>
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
                  <FollowFigure value={followers} /> {followersWord(followers)}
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

      {/* The race chip under the header row, across the page. Beside the
          avatar it had the name's column, a third of a 320px screen at
          large text, and the race's name broke inside its words. Hidden
          while empty: the chip shows nothing for a race that has passed. */}
      {trainingForSpaceId && !youBlockedThem && (
        <div className="empty:hidden">
          <TrainingForChip spaceId={trainingForSpaceId} />
        </div>
      )}

      {isOwnProfile ? (
        <div className="space-y-2">
          <Link
            to="/settings/profile"
            className={buttonClasses({ variant: "secondary", fullWidth: true })}
          >
            Edit profile
          </Link>
        </div>
      ) : (
        <>
          <FollowRequestBanner
            requesterUid={uid}
            name={name}
            onAccepted={() => adjustFollowing(1)}
          />
          <div className="flex items-center gap-2">
            {youBlockedThem ? (
              <Button
                variant="secondary"
                className="flex-1 text-sm"
                onClick={() => void handleUnblock()}
              >
                Unblock
              </Button>
            ) : (
              <FollowButton
                targetUid={uid}
                className="flex-1 text-sm"
                onFollowChange={(now, before) => {
                  // A request is not a follower yet.
                  if (now === "following") adjustFollowers(1);
                  else if (before === "following") adjustFollowers(-1);
                }}
              />
            )}
            <div className="relative">
              {/* A menu button (`useMenuButton`): it says it opens a menu,
                  the menu takes focus and arrow keys, and Escape puts
                  focus back here. A tap outside closes it, on a backdrop
                  that is not a control of its own, since a screen-sized
                  "Close menu" button would be a stop for every reader
                  and every Tab. */}
              <IconButton
                aria-label="More options"
                {...menuButtonProps}
                icon={<MoreHorizontal />}
                className="bg-muted hover:bg-muted/80 text-muted-foreground"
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
                    className="absolute right-0 top-full mt-1 z-20 w-44 origin-top-right overflow-hidden rounded-xl border border-border/50 bg-card shadow-xl transition-[opacity,transform] duration-150 ease-out starting:opacity-0 starting:[transform:scale(0.96)]"
                  >
                    <button
                      type="button"
                      {...menuItemProps}
                      onClick={chooseFromMenu(() => setShowReport(true))}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none transition-colors"
                    >
                      <Flag className="size-4" />
                      Report user
                    </button>
                    {!youBlockedThem && (
                      <button
                        type="button"
                        {...menuItemProps}
                        onClick={chooseFromMenu(() =>
                          setShowBlockConfirm(true)
                        )}
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-destructive-strong hover:bg-destructive/10 focus-visible:bg-destructive/10 focus-visible:outline-none transition-colors"
                      >
                        <Ban className="size-4" />
                        Block user
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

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
          {/* This week, from what they shared: all a profile can read, and
          the label says so. Replaced two lifetime-looking pills that
          summed the last ten shared posts. */}
          <Card tone="flat" className="@container">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <SectionLabel>Shared this week</SectionLabel>
              {streak > 0 && (
                <p className="flex items-center gap-1 text-xs font-semibold text-foreground">
                  <Flame size={14} className="text-streak" aria-hidden="true" />
                  <span>
                    <span className="font-mono tabular-nums">{streak}</span>-day
                    streak
                  </span>
                </p>
              )}
            </div>
            {postsLoading ? (
              /* The placeholder's tiles over the figures' own box, so it
                 is their height at any text size and not a pixel off. */
              <div
                role="status"
                aria-label="Loading this week’s shared sessions"
                className="grid"
              >
                <WeekFiguresBox />
                <div className={cn(WEEK_FIGURES, "col-start-1 row-start-1")}>
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="flex flex-col items-center gap-1.5 px-2 py-0.5"
                    >
                      <Skeleton className="h-6 w-10 rounded" stagger={i} />
                      <Skeleton className="h-3 w-14 rounded" stagger={i} />
                    </div>
                  ))}
                </div>
              </div>
            ) : postsFailed ? (
              <WeekWords>Couldn’t load this week’s sessions.</WeekWords>
            ) : week.sessions > 0 ? (
              <div className={WEEK_FIGURES}>
                <StatFigure
                  value={String(week.sessions)}
                  unit={plural(week.sessions, "session", "sessions")}
                />
                <StatFigure
                  value={distanceValue(week.distanceM, unit, 1)}
                  unit={`${distanceUnitLabel(unit)} run`}
                />
                <StatFigure
                  value={Math.round(
                    liftVolumeIn(week.volumeKg, liftUnit)
                  ).toLocaleString()}
                  unit={`${liftUnitLabel(liftUnit)} lifted`}
                />
              </div>
            ) : (
              <WeekWords>Nothing yet.</WeekWords>
            )}
          </Card>

          {/* The shelf (Trim1 call 3(c)): badges, then medals. On your
              own profile "See all" opens the whole badge collection in
              place; it was a tab under Analytics. */}
          <BadgeShelf
            badges={badges}
            failed={badgesFailed}
            ready={badgesReady}
            isOwn={isOwnProfile}
            open={badgesOpen}
            onToggle={setBadgesOpen}
            // The week card above changes height when the sessions arrive.
            settled={!postsLoading}
          />

          {/* The trophy case (Soc15): a medal for every challenge
              edition they reached a tier in. Drawn once the public
              profile has been read; a read that failed draws nothing. */}
          {medals && <TrophyCase medals={medals} isOwn={isOwnProfile} />}

          <section className="space-y-2" aria-labelledby="profile-sessions">
            <SectionHeading id="profile-sessions">
              Recent sessions
            </SectionHeading>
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
            ) : posts.length > 0 ? (
              posts.map((item) => (
                <ActivityCard key={item.id} feedItem={item} onDeleted={retry} />
              ))
            ) : isOwnProfile ? (
              <EmptyState
                icon={Users}
                headline="Nothing shared yet"
                sub="Share a session and it shows here."
                action={{ label: "Start a workout", href: "/program" }}
              />
            ) : (
              <EmptyState
                icon={Users}
                headline="No shared sessions yet"
                sub={`When ${name} shares a workout or run, it shows here.`}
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
