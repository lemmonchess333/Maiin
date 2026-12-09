/**
 * Space post card (Spc1 PR3). Author row (Tropos Team badge is
 * rules-backed), title/body, optional attached-session art — the SAME
 * hero grammar as the feed's ActivityCard (RouteScene glow for runs,
 * the lead lift's drawing for lifts, or the muscle figure on a post that
 * names no lead lift) — read-only engagement counts, and the
 * moderation kit: author delete, or report/block for everyone else.
 * photoUrl renders when present (written by the PR4 photo slice).
 */
import { BLOCK_DIALOG_DESCRIPTION } from "@/lib/blockCopy";
import { useEffect, useRef, useState } from "react";
import { doc, type Timestamp } from "firebase/firestore";
import {
  Ban,
  Flag,
  Flame,
  MessageCircle,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { blockUser } from "@/lib/socialApi";
import { getTimeAgo } from "@/lib/timeAgo";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import Avatar from "@/components/Avatar";
import ProfileLink from "@/components/social/ProfileLink";
import RouteScene from "@/components/social/RouteScene";
import MiniMuscleFigure, {
  hasMuscleFigure,
} from "@/components/social/MiniMuscleFigure";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import ReportModal from "@/components/social/ReportModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { IconButton } from "@/components/ui/IconButton";
import RollingNumber from "@/components/ui/RollingNumber";
import PropsBurstOverlay from "@/components/social/PropsBurstOverlay";
import { useDoubleTapProps } from "@/hooks/useDoubleTapProps";
import SectionLabel from "@/components/ui/SectionLabel";
import type { SpacePostDoc } from "./spaceTypes";
import { distanceValue, paceMinSec } from "@/lib/runLabels";
import { distanceUnitLabel, paceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { deleteDocGuarded } from "@/lib/firestoreWrite";
import { spacePostReportTargetId } from "@/lib/reportTargetIds";

export default function SpacePostCard({
  spaceId,
  postId,
  post,
  onRemoved,
  liked = false,
  likeDelta = 0,
  onToggleLike,
  commentDelta = 0,
  onOpenComments,
}: {
  spaceId: string;
  postId: string;
  post: SpacePostDoc;
  onRemoved: (postId: string) => void;
  /** SOC-P2c — viewer's like state + optimistic count delta + toggle.
   *  When onToggleLike is absent the count renders read-only (the
   *  pre-P2c behaviour). */
  liked?: boolean;
  likeDelta?: number;
  onToggleLike?: () => void;
  /** SOC-P2g — opens the comment sheet; the count is the stored
   *  server-owned value plus this session's delta. */
  commentDelta?: number;
  onOpenComments?: () => void;
}) {
  const unit = useDistanceUnit();
  // Lift18: the poster's volume, stored in kg, in the reader's unit.
  const liftUnit = useLiftUnit();
  const uid = useUid();
  const { addBlocked } = useBlockedUsers();
  const [showMenu, setShowMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [propsCelebrating, setPropsCelebrating] = useState(false);
  const [doubleTapBurst, setDoubleTapBurst] = useState(false);
  const propsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (propsTimer.current) clearTimeout(propsTimer.current);
      if (burstTimer.current) clearTimeout(burstTimer.current);
    },
    []
  );
  const triggerDoubleTapBurst = () => {
    setDoubleTapBurst(true);
    if (burstTimer.current) clearTimeout(burstTimer.current);
    burstTimer.current = setTimeout(() => setDoubleTapBurst(false), 620);
  };
  const handlePropsToggle = () => {
    if (!liked) {
      setPropsCelebrating(true);
      if (propsTimer.current) clearTimeout(propsTimer.current);
      propsTimer.current = setTimeout(() => setPropsCelebrating(false), 400);
    }
    onToggleLike?.();
  };
  const doubleTapHandlers = useDoubleTapProps(() => {
    if (!onToggleLike) return;
    if (!liked) {
      handlePropsToggle();
    } else {
      haptic("light");
    }
    triggerDoubleTapBurst();
  });

  const isAuthor = uid === post.authorId;
  const activity = post.activity;
  const hasRunRoute =
    activity?.type === "run" &&
    !!activity.routePreview &&
    activity.routePreview.length > 1;
  const isRunAttach =
    activity?.type === "run" &&
    (hasRunRoute ||
      (activity.distance ?? 0) > 0 ||
      (activity.avgPace ?? 0) > 0 ||
      (activity.duration ?? 0) > 0);
  const leadArt =
    activity?.type === "workout" && activity.leadExerciseId
      ? getFormArtCutout(activity.leadExerciseId)
      : null;
  const hasMuscleArt =
    activity?.type === "workout" &&
    hasMuscleFigure(activity.muscleGroups ?? []);
  const isLiftAttach =
    activity?.type === "workout" &&
    (!!leadArt ||
      hasMuscleArt ||
      (activity.totalVolume ?? 0) > 0 ||
      (activity.exerciseCount ?? 0) > 0);

  const removePost = async () => {
    try {
      await deleteDocGuarded(doc(db, "spaces", spaceId, "posts", postId));
      haptic("light");
      onRemoved(postId);
    } catch {
      toast.error("Couldn’t delete the post. Try again.");
    }
  };

  return (
    <article
      className="relative rounded-2xl bg-card surface-flat overflow-hidden touch-manipulation"
      {...doubleTapHandlers}
    >
      <PropsBurstOverlay visible={doubleTapBurst} />
      {/* Attached-session art: a full-bleed top panel on the card's own
          flat surface, ActivityCard's hero grammar. */}
      {isRunAttach &&
        activity &&
        (() => {
          const runStats =
            (activity.distance ?? 0) > 0 || (activity.avgPace ?? 0) > 0 ? (
              <div
                className={cn(
                  "flex items-end gap-3 px-3.5",
                  hasRunRoute && "shrink-0 pb-2.5"
                )}
              >
                {(activity.distance ?? 0) > 0 && (
                  <div className="min-w-0">
                    <p className="text-xl font-bold font-figure tabular-nums leading-none text-running">
                      {distanceValue(activity.distance ?? 0, unit, 2)}
                    </p>
                    <SectionLabel className="mt-0.5">
                      {distanceUnitLabel(unit)}
                    </SectionLabel>
                  </div>
                )}
                {(activity.avgPace ?? 0) > 0 && (
                  <div className="ml-auto min-w-0 text-right">
                    <p className="text-sm font-bold font-mono tabular-nums leading-none text-foreground">
                      {paceMinSec(activity.avgPace!, unit)}
                    </p>
                    <SectionLabel className="mt-0.5">
                      {paceUnitLabel(unit)}
                    </SectionLabel>
                  </div>
                )}
              </div>
            ) : null;
          return (
            <div
              className={cn(
                "relative border-b border-border/50",
                hasRunRoute ? "h-24" : "py-3"
              )}
            >
              {hasRunRoute ? (
                /* The numbers in a row under the route, not over it, as on
                    the feed's card: laid over it, a route starting at a corner
                    drew its start ring on one. */
                <RouteScene
                  preview={activity.routePreview!}
                  footer={runStats}
                />
              ) : (
                runStats
              )}
            </div>
          );
        })()}
      {isLiftAttach &&
        activity &&
        (() => {
          const hasArt = Boolean(leadArt || hasMuscleArt);
          const liftStats = (
            <>
              {(activity.totalVolume ?? 0) > 0 && (
                <div
                  className={
                    hasArt ? "absolute bottom-2.5 left-3.5" : "min-w-0"
                  }
                >
                  <p className="text-xl font-bold font-figure tabular-nums leading-none text-lifting">
                    {Math.round(
                      liftVolumeIn(activity.totalVolume ?? 0, liftUnit)
                    ).toLocaleString()}
                  </p>
                  <SectionLabel className="mt-0.5">
                    {liftUnitLabel(liftUnit)} volume
                  </SectionLabel>
                </div>
              )}
              {(activity.exerciseCount ?? 0) > 0 && (
                <div
                  className={
                    hasArt
                      ? "absolute bottom-2.5 right-3.5 text-right"
                      : "ml-auto min-w-0 text-right"
                  }
                >
                  <p className="text-sm font-bold font-mono tabular-nums leading-none text-foreground">
                    {activity.exerciseCount}
                  </p>
                  <SectionLabel className="mt-0.5">
                    {activity.circuit
                      ? activity.exerciseCount === 1
                        ? "move"
                        : "moves"
                      : activity.exerciseCount === 1
                        ? "exercise"
                        : "exercises"}
                  </SectionLabel>
                </div>
              )}
            </>
          );
          return (
            <div
              className={cn(
                "relative border-b border-border/50 overflow-hidden",
                hasArt ? "h-24" : "py-3"
              )}
            >
              {/* Centred: the volume holds the left corner and the exercise
                  count the right, which a drawing at the right covered. */}
              {leadArt ? (
                <img
                  src={formArtCutoutUrl(leadArt)}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  decoding="async"
                  loading="lazy"
                  data-lead-drawing=""
                  className="pointer-events-none absolute inset-y-1.5 left-1/2 h-[calc(100%-0.75rem)] w-1/3 -translate-x-1/2 object-contain object-bottom"
                />
              ) : hasMuscleArt ? (
                <div className="absolute inset-0 flex items-center justify-center py-1.5">
                  <MiniMuscleFigure
                    categories={activity.muscleGroups ?? []}
                    className="h-full w-auto"
                  />
                </div>
              ) : null}
              {hasArt ? (
                liftStats
              ) : (
                <div className="flex items-end gap-3 px-3.5">{liftStats}</div>
              )}
            </div>
          );
        })()}

      {/* Padding and gaps in px, so larger text does not take the room
          its own words need. */}
      <div className="p-[16px] space-y-2">
        {/* The picture gives its room to the name and the time under 10em
            of card (2× text on the phone), where beside it and the menu
            "Pinned" had a column too narrow for the word. The badge wraps
            under the name rather than off the card. */}
        <div className="@container flex items-center gap-[10px]">
          <ProfileLink
            uid={!post.official ? post.authorId : null}
            ariaLabel={`View ${post.authorName}’s profile`}
            className="shrink-0 @max-[10em]:hidden"
          >
            <Avatar
              photoURL={post.authorPhotoURL}
              displayName={post.authorName}
              size="md"
            />
          </ProfileLink>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              {post.official ? (
                <p className="max-w-full text-sm font-semibold text-foreground truncate">
                  {post.authorName}
                </p>
              ) : (
                <ProfileLink
                  uid={post.authorId}
                  className="block max-w-full text-sm font-semibold text-foreground truncate hover:underline"
                >
                  {post.authorName}
                </ProfileLink>
              )}
              {post.official && (
                /* The success tint with its AA text step: the fixed green
                   as ink measured 2.24:1 on the light card. */
                <span className="inline-flex max-w-full items-center text-micro font-semibold px-1.5 py-0.5 rounded bg-muted text-foreground">
                  Tropos Team
                </span>
              )}
            </div>
            {/* Pinned rides the time line, not the name row: beside the
                name and the Team badge it squeezed the name to "Tropos T…". */}
            <p className="text-micro text-muted-foreground">
              {[
                (post.createdAt as Timestamp)?.toDate
                  ? getTimeAgo((post.createdAt as Timestamp).toDate())
                  : "",
                post.pinned ? "Pinned" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {uid && (
            <div className="relative">
              <IconButton
                onClick={() => setShowMenu(!showMenu)}
                aria-label="Post options"
                aria-expanded={showMenu}
                icon={<MoreHorizontal />}
              />
              {showMenu && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    role="presentation"
                    aria-hidden="true"
                    onClick={() => setShowMenu(false)}
                  />
                  <div
                    className="absolute right-0 top-8 z-20 w-44 origin-top-right rounded-xl border border-border bg-card py-1 shadow-lg transition-[opacity,transform] duration-150 ease-out starting:opacity-0 starting:[transform:scale(0.96)]"
                    role="menu"
                    tabIndex={-1}
                    ref={(el) => el?.focus()}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setShowMenu(false);
                    }}
                  >
                    {isAuthor ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowMenu(false);
                          setShowDeleteConfirm(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive-strong hover:bg-muted transition-colors"
                      >
                        <Trash2 className="size-4" />
                        Delete post
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setShowMenu(false);
                            setShowReport(true);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                        >
                          <Flag className="size-4 text-muted-foreground" />
                          Report post
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setShowMenu(false);
                            setShowBlockConfirm(true);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive-strong hover:bg-muted transition-colors"
                        >
                          <Ban className="size-4" />
                          Block user
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {post.title && (
          <p className="text-sm font-bold text-foreground">{post.title}</p>
        )}
        <p className="text-sm text-foreground/90 leading-snug whitespace-pre-wrap">
          {post.body}
        </p>

        {/* PR4 photo slice renders here when photoUrl is present. */}
        {post.photoUrl && (
          <img
            src={post.photoUrl}
            alt=""
            loading="lazy"
            className="w-full max-h-80 object-cover rounded-xl"
          />
        )}

        {/* Engagement row. SOC-P2c: the flame is a real toggle when the
            page supplies onToggleLike (props for the post — the same
            grammar as the feed's ActivityCard); the count is the stored
            server-owned value plus this session's optimistic delta.
            Comment counts open the comment sheet via onOpenComments
            (P2g shipped them — this line used to call them a later slice);
            zero comment counts render nothing rather than dead chrome. */}
        {(() => {
          const displayLikeCount = Math.max(
            0,
            (post.likeCount ?? 0) + likeDelta
          );
          return (
            <div className="flex items-center gap-4 pt-1 text-muted-foreground">
              {onToggleLike ? (
                <button
                  type="button"
                  onClick={handlePropsToggle}
                  /* With a count drawn beside the flame, the name starts
                     with it ("5 props, give props"), as Voice Control is
                     spoken to with the words on the screen (WCAG 2.5.3),
                     then what a tap does, as the feed card's count says. */
                  aria-label={
                    displayLikeCount > 0
                      ? `${displayLikeCount} props, ${liked ? "remove yours" : "give props"}`
                      : liked
                        ? "Remove props"
                        : "Give props"
                  }
                  aria-pressed={liked}
                  className="flex items-center gap-1 text-xs font-medium font-mono tabular-nums p-3.5 -m-3.5 active:scale-90 transition-transform"
                  style={liked ? { color: THEME.amberLight } : undefined}
                >
                  <span className="relative inline-flex items-center justify-center">
                    {propsCelebrating && (
                      <span
                        aria-hidden="true"
                        data-props-halo=""
                        className="pointer-events-none absolute inset-0 rounded-full border-2 ds-props-halo"
                        style={{ borderColor: THEME.amberLight }}
                      />
                    )}
                    <Flame
                      className={cn("size-4", propsCelebrating && "ds-props-pop")}
                      aria-hidden
                      fill={liked ? "currentColor" : "none"}
                    />
                  </span>
                  {displayLikeCount > 0 ? (
                    <RollingNumber
                      value={displayLikeCount}
                      formatted={String(displayLikeCount)}
                    />
                  ) : (
                    ""
                  )}
                </button>
              ) : (
                displayLikeCount > 0 && (
                  <span className="flex items-center gap-1 text-xs font-medium font-mono tabular-nums">
                    <Flame className="size-4" aria-hidden />
                    {displayLikeCount}
                  </span>
                )
              )}
              {(() => {
                const displayCommentCount = Math.max(
                  0,
                  (post.commentCount ?? 0) + commentDelta
                );
                return onOpenComments ? (
                  <button
                    type="button"
                    onClick={onOpenComments}
                    aria-label={
                      displayCommentCount > 0
                        ? `${displayCommentCount} ${displayCommentCount === 1 ? "comment" : "comments"}`
                        : "Comments"
                    }
                    className="flex items-center gap-1 text-xs font-medium font-mono tabular-nums p-3.5 -m-3.5 active:scale-90 transition-transform"
                  >
                    <MessageCircle className="size-4" aria-hidden />
                    {displayCommentCount > 0 ? displayCommentCount : ""}
                  </button>
                ) : (
                  displayCommentCount > 0 && (
                    <span className="flex items-center gap-1 text-xs font-medium font-mono tabular-nums">
                      <MessageCircle className="size-4" aria-hidden />
                      {displayCommentCount}
                    </span>
                  )
                );
              })()}
            </div>
          );
        })()}
      </div>

      {showReport && (
        <ReportModal
          targetType="space_post"
          targetId={spacePostReportTargetId(spaceId, postId)}
          targetAuthorUid={post.authorId}
          onClose={() => setShowReport(false)}
        />
      )}

      <ConfirmDialog
        open={showDeleteConfirm}
        title="Delete this post?"
        description="This can’t be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          setShowDeleteConfirm(false);
          await removePost();
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      <ConfirmDialog
        open={showBlockConfirm}
        title="Block this user?"
        description={BLOCK_DIALOG_DESCRIPTION}
        confirmLabel="Block"
        destructive
        onConfirm={async () => {
          setShowBlockConfirm(false);
          if (!uid) return;
          haptic("heavy");
          try {
            await blockUser(uid, post.authorId);
            addBlocked(post.authorId);
            toast.success(`Blocked ${post.authorName}`);
          } catch {
            toast.error(`Couldn’t block ${post.authorName}. Try again.`);
          }
        }}
        onCancel={() => setShowBlockConfirm(false)}
      />
    </article>
  );
}
