import { BLOCK_DIALOG_DESCRIPTION } from "@/lib/blockCopy";
import {
  Fragment,
  useState,
  memo,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import { formatClock } from "@/utils/formatters";
import SectionLabel from "@/components/ui/SectionLabel";
import MetaLine from "@/components/ui/MetaLine";
import RollingNumber from "@/components/ui/RollingNumber";
import { Link } from "react-router-dom";
import InlineFollow from "@/components/social/InlineFollow";
import { useAuth } from "../../lib/auth";
import { giveHighFive, getKudosList, blockUser } from "../../lib/socialApi";
import { useBlockedUsers } from "../../hooks/useBlockedUsers";
import { useRestrictedStatus } from "../../hooks/useRestrictedStatus";
import {
  isRestrictedRefusal,
  showRestrictedToast,
} from "../../lib/accountRestriction";
import {
  activityExercisesToRoutine,
  type SavedRoutineExercise,
} from "../../lib/savedRoutines";
import {
  liftPostExerciseCount,
  liftPostLead,
  liftPostLeadArt,
  liftPostRowDone,
  liftPostRows,
  type LiftPostRow,
} from "../../lib/liftPost";
import { circuitPostOf } from "../../lib/circuitPost";
import { generatedDayType } from "@/lib/liftDayLabel";
import { postTitle } from "@/lib/postTitle";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { formatKitLoad } from "@/features/program/loadSteps";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { formatLoad, liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { movementCategoryLabel } from "../../lib/exerciseMovementCategory";
import CommentSheet from "./CommentSheet";
import SaveRoutineSheet from "./SaveRoutineSheet";
import SupersetTag from "@/components/workout/SupersetTag";
import ExerciseCompareSheet from "./ExerciseCompareSheet";
import ReportModal from "./ReportModal";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { FeedItem } from "../../hooks/useSocialFeed";
import { THEME } from "../../lib/theme";
import { PRESS_ROUND } from "../ui/buttonClasses";
import { doc } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { deleteDocGuarded } from "@/lib/firestoreWrite";
import ProfileLink from "./ProfileLink";
import Avatar from "../Avatar";
import BlockAwareAvatar from "./BlockAwareAvatar";
import {
  propsLine,
  readPropsGivers,
  shownPropsGivers,
} from "@/lib/propsGivers";
import { haptic } from "../../lib/haptic";
import { useMenuButton } from "../../hooks/useMenuButton";
import { cn } from "@/lib/utils";
import {
  Check,
  MessageCircle,
  Trophy,
  Mountain,
  Share,
  Target,
  MoreHorizontal,
  Flag,
  Ban,
  BookmarkPlus,
  Bookmark,
  Medal,
  ChevronRight,
  Trash2,
} from "lucide-react";
import { toast } from "@/lib/toast";
import {
  LiftIcon,
  PropsIcon,
  RunIcon,
  StreakIcon,
} from "@/components/icons/TroposIcons";

import MiniMuscleFigure, { hasMuscleFigure } from "./MiniMuscleFigure";
import RouteScene from "./RouteScene";
import RouteMapHero from "./RouteMapHero";
import { hasRouteMap } from "./routeMapSrc";
import PostPhotoGrid from "./PostPhotoGrid";
import { postPhotosOf } from "@/lib/postPhotos";
import { getTimeAgo } from "../../lib/timeAgo";
import { Spinner } from "../ui/Spinner";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { distanceValue, distanceLabel, paceMinSec } from "@/lib/runLabels";
import {
  distanceUnitLabel,
  paceUnitLabel,
  elevationUnitLabel,
} from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { elevationLabel } from "@/lib/runLabels";
import { commentQuickChips } from "@/lib/commentChips";
import { postMomentsOf } from "@/lib/postMoments";
import { postMomentLines, type PostMomentLines } from "./postMomentLines";

const formatDur = formatClock;

/* Written out whole, so Tailwind sees every class it has to build. The
   run's figures and the lift's, three to a row where the card has room. */
const STAT_COLUMNS =
  "grid-cols-[repeat(3,minmax(max-content,1fr))] @max-[17.5em]:grid-cols-[repeat(2,minmax(max-content,1fr))] @max-[14.5em]:grid-cols-[minmax(max-content,1fr)]";

/** The exercise rows a card in a list draws; the post's own page draws
 *  them all. */
const FEED_EXERCISE_ROWS = 3;

/** One figure of a lift's lead, with its unit, and the sign that joins it
 *  to the figure before ("×" before reps). */
interface LeadPart {
  value: string;
  unit?: string;
  joiner?: string;
}

/** A moment's icon (Soc15). */
const MOMENT_ICONS: Record<
  PostMomentLines["icon"],
  typeof Trophy | typeof StreakIcon
> = {
  trophy: Trophy,
  medal: Medal,
  flame: StreakIcon,
  flag: Flag,
};

interface ActivityCardProps {
  fresh?: boolean;
  bookmarked?: boolean;
  onBookmark?: () => void;
  feedItem: FeedItem;
  onShare?: (item: FeedItem) => void;
  /** Offer Follow beside the author when the viewer doesn't follow them
   *  (Explore). Never on your own post. */
  followAuthor?: boolean;
  /** Open the comments as the card mounts: a comment notice opens the
   *  post to answer it. */
  openComments?: boolean;
  /** Draw every exercise on the post, as its own page does. A card in a
   *  list draws the first three and links the rest to that page. */
  allExercises?: boolean;
  /** Open the post from the card's title, numbers and hero. Off on the
   *  post's own page, where they would lead back to it. */
  linkToPost?: boolean;
  /** The comment button's own action, where the comments are on the page
   *  rather than in the card's sheet (the post's own page). The card then
   *  has no sheet. */
  onComment?: () => void;
  /** Comments added or deleted outside the card, which its count adds,
   *  as it adds those from its own sheet. */
  commentDelta?: number;
  /** Called after the post author deletes their own activity post. */
  onDeleted?: (activityId: string) => void;
  /** The author's name is the post's heading, one step under the heading
   *  the post comes after. */
  headingLevel?: 2 | 3;
}

function ActivityCard({
  fresh,
  bookmarked,
  onBookmark,
  feedItem,
  onShare,
  followAuthor,
  openComments = false,
  allExercises = false,
  linkToPost = true,
  onComment,
  commentDelta: outsideDelta = 0,
  onDeleted,
  headingLevel = 2,
}: ActivityCardProps) {
  const nameId = useId();
  const { user, profile } = useAuth();
  /* The VIEWER's unit, not the poster's — a feed reads in the units of
     whoever is reading it, which is what every social running app does. */
  const unit = useDistanceUnit();
  /* Lift18: someone else's loads in the reader's unit, as their distance
     is. Posts store kg. */
  const liftUnit = useLiftUnit();
  const volumeFigure = (kg: number) =>
    Math.round(liftVolumeIn(kg, liftUnit)).toLocaleString();
  const volumeLabel = `${liftUnitLabel(liftUnit)} volume`;
  const { blocked, addBlocked } = useBlockedUsers();
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const [liked, setLiked] = useState(feedItem.liked ?? false);
  const [kudosCount, setKudosCount] = useState(feedItem.kudosCount ?? 0);
  const [prevPropLiked, setPrevPropLiked] = useState(feedItem.liked);
  const [prevPropKudosCount, setPrevPropKudosCount] = useState(
    feedItem.kudosCount
  );
  if (
    feedItem.liked !== prevPropLiked ||
    feedItem.kudosCount !== prevPropKudosCount
  ) {
    setPrevPropLiked(feedItem.liked);
    setPrevPropKudosCount(feedItem.kudosCount);
    if (feedItem.liked !== undefined) setLiked(feedItem.liked);
    if (feedItem.kudosCount !== undefined) setKudosCount(feedItem.kudosCount);
  }
  const [showCommentSheet, setShowCommentSheet] = useState(openComments);
  const [commentSheetMounted, setCommentSheetMounted] = useState(openComments);
  if (showCommentSheet && !commentSheetMounted) {
    setCommentSheetMounted(true);
  }
  /* Comments added or deleted from this card's sheet. The post's own
     count is written by the server and reaches the card only on the next
     feed read, so the card adds what it saw happen. */
  const [commentDelta, setCommentDelta] = useState(0);
  const propsContextId = useId();
  const propsInFlight = useRef(false);
  const [propsFailed, setPropsFailed] = useState(false);
  const [propsSending, setPropsSending] = useState(false);
  const [propsCelebrating, setPropsCelebrating] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [kudosError, setKudosError] = useState(false);
  // The hand's pulse ends on a timer; a card that goes away first clears
  // it, so it never sets state on an unmounted card.
  const propsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (propsTimer.current) clearTimeout(propsTimer.current);
    },
    []
  );
  const [showKudosList, setShowKudosList] = useState(false);
  const [kudosUsers, setKudosUsers] = useState<
    { userId: string; userName: string; photoURL?: string }[]
  >([]);
  const menu = useMenuButton();
  const [showReport, setShowReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [showSaveRoutine, setShowSaveRoutine] = useState(false);
  const [compareTarget, setCompareTarget] = useState<{
    name: string;
    summary: string;
    setCount: number;
    targetReps: number;
    targetWeightKg: number;
  } | null>(null);
  const activity = feedItem.activity;
  const commentTotal = Math.max(
    0,
    (activity?.commentCount ?? 0) + commentDelta + outsideDelta
  );
  const showFollow =
    !!followAuthor && !!feedItem.authorId && feedItem.authorId !== user?.uid;

  /* "Save as routine" gate.
     - Only workout activities (runs aren't routines).
     - Only when the activity has the structured PR-4 exercise payload —
       activities posted before that ship had `{ name, summary }` only,
       which can't reliably be reconstructed into a runnable routine.
     Self-author is intentionally NOT excluded: bookmarking your own
     past workout to re-run it later is a primary use case (lightweight
     programming via the feed), not a footgun. */
  const rawExercises = activity?.exercises as unknown[] | undefined;
  const hasStructuredExercises =
    Array.isArray(rawExercises) &&
    rawExercises.length > 0 &&
    typeof (rawExercises[0] as { setCount?: unknown }).setCount === "number";
  /* The exercises the card draws: one with no set done is left out of
     the routine as it is left off the card. */
  const routineExercises: SavedRoutineExercise[] =
    feedItem.type === "workout" && hasStructuredExercises
      ? activityExercisesToRoutine(rawExercises.filter(liftPostRowDone))
      : [];
  const canSaveRoutine = routineExercises.length > 0;

  const activityTitle = postTitle(activity);
  const isRun = feedItem.type === "run";
  const isHybrid = !!(
    activity?.routePreview &&
    (activity.routePreview as { lat: number; lon: number }[]).length > 1 &&
    activity?.exercises &&
    (activity.exercises as unknown[]).length > 0
  );

  const handleHighFive = async () => {
    if (!user || liked || propsInFlight.current) return; // One-way — can't undo
    // A restricted account gives no props (S4e); the tap says why.
    if (isRestricted) {
      haptic("error");
      showRestrictedToast();
      return;
    }
    propsInFlight.current = true;
    setPropsSending(true);
    setPropsFailed(false);
    // Optimistic UI
    setLiked(true);
    setKudosCount((c) => c + 1);
    // Animate
    setPropsCelebrating(true);
    if (propsTimer.current) clearTimeout(propsTimer.current);
    propsTimer.current = setTimeout(() => setPropsCelebrating(false), 400);
    haptic("light");

    try {
      // 2026-05-26 audit PR 3 (finding #6) — kudos notification is
      // now written server-side inside `toggleKudosCallable`, so the
      // client no longer makes a separate /notifications/* write.
      // The `fromName` sent here is ignored: the callable names the
      // sender from their public profile, server-side.
      const serverLiked = await giveHighFive(feedItem.activityId, user.uid, {
        fromName: profile?.displayName || "Someone",
      });
      if (serverLiked === false) {
        setLiked(false);
        setKudosCount((c) => Math.max(0, c - 2));
      }
    } catch (err) {
      // Network / auth failure — revert the optimistic flip so the
      // UI reflects the server truth. Error haptic signals the bounce.
      setLiked(false);
      setKudosCount((c) => Math.max(0, c - 1));
      haptic("error");
      // A restriction that landed after the feed loaded.
      if (isRestrictedRefusal(err)) showRestrictedToast();
      else setPropsFailed(true);
    } finally {
      propsInFlight.current = false;
      setPropsSending(false);
    }
  };

  const [kudosLoading, setKudosLoading] = useState(false);
  const givers = shownPropsGivers(readPropsGivers(activity?.recentPropsBy), {
    viewerUid: user?.uid ?? null,
    viewerGave: liked,
    blocked,
    viewerPhotoURL: profile?.photoURL,
  });
  const givenBy = propsLine(givers, kudosCount);

  const handleShowKudosList = async () => {
    if (showKudosList) {
      setShowKudosList(false);
      return;
    }
    setShowKudosList(true);
    setKudosLoading(true);
    setKudosError(false);
    try {
      const users = await getKudosList(feedItem.activityId);
      setKudosUsers(users);
    } catch {
      // Fetch failed — mark error explicitly so an empty list isn't misread
      // as a network failure and popup can be re-opened to retry.
      setKudosUsers([]);
      setKudosError(true);
    } finally {
      setKudosLoading(false);
    }
  };

  const createdAtObj = feedItem.createdAt as
    { toDate?: () => Date } | undefined;
  const timeAgo = createdAtObj?.toDate ? getTimeAgo(createdAtObj.toDate()) : "";
  const chips = commentQuickChips(feedItem.type);

  /* A circuit (Circ1) posts no exercise rows: its rounds, interval and
     moves come under `circuit`, and its moves are drawn as the rows are,
     by name. An app from before circuits draws the same post as a workout
     with a count of exercises and its minutes. */
  const circuit = isRun ? null : circuitPostOf(activity?.circuit);
  /* Every shape of lift post the feed holds, read one way: a post made
     from a saved workout once wrote rows with no summary, and drawing them
     broke the card. */
  const exercises: LiftPostRow[] = circuit
    ? circuit.moves.map((move) => ({
        name: move.name,
        summary: "",
        structured: null,
      }))
    : liftPostRows(activity?.exercises, liftUnit);
  /* The exercises done, as the post's page lists them: a stored count can
     include one with no set done. */
  const exerciseCount = circuit
    ? circuit.moves.length
    : activity
      ? liftPostExerciseCount(activity)
      : 0;
  /* The movement labels, less one that only repeats the title (or the
     summary drawn in its place): a Push day's post is titled "Push"
     already. */
  const titleKey = (activityTitle || feedItem.summary)?.trim().toLowerCase();
  const muscleLabels = circuit
    ? [`${circuit.workSeconds} s on, ${circuit.restSeconds} s off`]
    : Array.from(
        new Set(
          ((activity?.muscleGroups as string[] | undefined) ?? []).map(
            movementCategoryLabel
          )
        )
      ).filter((label) => label.trim().toLowerCase() !== titleKey);
  const prCount = activity?.prCount as number | undefined;
  /* A circuit leads with its rounds, as a lift with its volume. One ended
     before a whole round leads with its minutes, never "0 rounds", and
     the minutes are not said twice. */
  const circuitMinutesLead = !!circuit && circuit.rounds === 0;
  const circuitLead = circuit
    ? circuitMinutesLead
      ? { value: Math.round((activity?.duration ?? 0) / 60), label: "min" }
      : {
          value: circuit.rounds,
          label: circuit.rounds === 1 ? "round" : "rounds",
        }
    : null;
  /* What happened to the author in the session (Soc15): read whole, so a
     malformed or older post draws none. */
  const moments = postMomentsOf(activity?.moments);
  /* The author's photos of the session (Soc15 call 2), at most four. */
  const photos = postPhotosOf(activity?.photos);
  /* A PR moment's exercise, by the id its row on the post carries: a
     kettlebell reads in whole bells in lb. */
  const momentExerciseId = (name: string) => {
    const row = (Array.isArray(rawExercises) ? rawExercises : []).find(
      (item) => (item as { name?: unknown } | null)?.name === name
    ) as { exerciseId?: unknown } | undefined;
    return typeof row?.exerciseId === "string" ? row.exerciseId : undefined;
  };

  /* ---- Hero panels (Social uplift v1; feed PR refinement Dec 29) ----
     Each stands on the card's own flat surface, ruled off from the post
     under it, with no tint or gradient behind the art (DESIGN_GUIDE
     §14o). Runs lead with the distance, as large as a lift's figure,
     with the route in its own shape beside it (so the km cell drops out
     of the stats strip below, no double-printing). Hybrid cards keep the route scene only — two hero
     panels on one card would fight.

     Lifting feed cards put the author and caption first. Only a recorded
     best uses a gold hero with its own released exercise art; other
     workouts use the compact summary and rows. The full post and circuit
     views retain their prior hero presentation. */
  const routePreview =
    activity?.routePreview &&
    (activity.routePreview as { lat: number; lon: number }[]).length > 1
      ? (activity.routePreview as { lat: number; lon: number }[])
      : undefined;
  /* A run says its distance in its lead panel, route or no route; a
     hybrid card has that panel only where there is a route to draw. */
  const distanceLeads =
    (activity?.distance || 0) > 0 && (!!routePreview || (isRun && !isHybrid));
  const muscleCategories =
    (activity?.muscleGroups as string[] | undefined) ?? [];
  const isLift = !isRun && !isHybrid && !!activity;
  // The approved feed card has a hero only for an actual best; the full
  // activity page and circuits keep their existing specialised layouts.
  const compactLift = isLift && !circuit && !allExercises && linkToPost;
  const lead =
    isLift && !circuit
      ? liftPostLead({
          moments,
          exercises: activity?.exercises,
          prHit: feedItem.prHit || activity?.prHit,
          prExercise: feedItem.prExercise || activity?.prExercise,
          prWeight: feedItem.prWeight || activity?.prWeight,
        })
      : null;
  /* The lead lift's drawing beside the figure: the drawing of the lift
     the figure is of, and never another's beside a best (a squat drawn
     beside a curl's best would read as the squat's). The session's lead
     lift where the figure is the circuit's rounds or the volume. */
  const leadArt =
    !isLift || (compactLift && lead?.kind !== "best")
      ? null
      : lead
        ? lead.exerciseId
          ? getFormArtCutout(lead.exerciseId)
          : null
        : liftPostLeadArt(circuit ? circuit.moves : activity?.exercises);
  const leadMuscles =
    isLift && !compactLift && !leadArt && hasMuscleFigure(muscleCategories);
  /* The volume leads only a post with nothing else to lead with, and then
     it is not repeated in the figures under the rows. */
  const volumeLeads =
    isLift &&
    !compactLift &&
    !lead &&
    !circuit &&
    (activity?.totalVolume ?? 0) > 0;
  const leadIsBest = lead?.kind === "best";
  // A first set may differ from the actual PR. Only fold a row into the
  // hero when its stored weight and reps match exactly, the exercise name
  // is unique, and there is no superset detail to preserve.
  const matchingBestRows = leadIsBest
    ? exercises.filter((row) => row.name === lead.exercise)
    : [];
  const bestRow =
    compactLift &&
    leadIsBest &&
    lead.reps !== null &&
    matchingBestRows.length === 1 &&
    matchingBestRows[0].structured &&
    matchingBestRows[0].superset === undefined &&
    matchingBestRows[0].structured.targetWeightKg === lead.weightKg &&
    matchingBestRows[0].structured.targetReps === lead.reps
      ? matchingBestRows[0]
      : undefined;
  const remainingRows = bestRow
    ? exercises.filter((row) => row !== bestRow)
    : exercises;
  const shownExercises = allExercises
    ? remainingRows
    : remainingRows.slice(0, FEED_EXERCISE_ROWS - (bestRow ? 1 : 0));
  const moreExercises = remainingRows.length - shownExercises.length;
  const showExerciseCount =
    exerciseCount > 0 &&
    (compactLift || shownExercises.length === 0 || moreExercises > 0);
  const leadSetCount =
    bestRow?.structured?.setCount ?? (lead?.kind === "set" ? lead.sets : 0);
  const compareBest =
    bestRow?.structured && !!user?.uid && activity?.authorId !== user.uid
      ? { name: bestRow.name, summary: bestRow.summary, ...bestRow.structured }
      : null;
  /* The PR moment the lead shows is not drawn again in the moment rows,
     nor an older post's PR line under them. */
  const shownMoments = moments.filter(
    (moment) => !lead || lead.kind !== "best" || moment !== lead.moment
  );
  const legacyPrLeads = leadIsBest && lead.moment === null;
  /* The count of bests says something only beyond the one the lead names. */
  const bestsBeyondLead = Math.max(0, (prCount ?? 0) - (leadIsBest ? 1 : 0));

  /* The card opens its post from its title, its numbers and its hero, as
     a card does in Strava and Hevy. Each is its own link, so the props,
     comment and menu buttons, the author and a compare row stay targets
     of their own with nothing interactive inside a link. One of them
     takes a stop in the tab order, the one that names the post; the
     others are there for a finger. */
  const postHref = `/activity/${encodeURIComponent(feedItem.activityId)}`;
  /* What the lift's numbers link holds: a link with nothing in it would
     be an empty stop for a screen reader. */
  const hasLiftStats =
    muscleLabels.length > 0 ||
    (!volumeLeads && (activity?.totalVolume ?? 0) > 0) ||
    showExerciseCount ||
    bestsBeyondLead > 0 ||
    (!isHybrid && !circuitMinutesLead && (activity?.duration ?? 0) > 0);
  const hasCaption =
    typeof activity?.caption === "string" && activity.caption.trim().length > 0;
  const hasPostText = !!activityTitle || !!feedItem.summary || hasCaption;
  const toPost = (
    content: ReactNode,
    {
      focusable,
      className = "block",
    }: { focusable: boolean; className?: string }
  ) =>
    linkToPost ? (
      <Link
        to={postHref}
        className={className}
        tabIndex={focusable ? undefined : -1}
      >
        {content}
      </Link>
    ) : (
      content
    );

  /* The distance, on the size the lift's lead figure takes, with its unit
     on the same line. */
  const distanceFigure = distanceLeads && (
    <p
      data-lead-figure=""
      className="flex flex-wrap items-baseline gap-x-2 text-4xl @max-[16em]:text-3xl font-extrabold font-figure text-running"
    >
      <span className="whitespace-nowrap">
        {distanceValue(activity?.distance || 0, unit, 2)}
      </span>{" "}
      <span className="font-sans text-base font-semibold text-muted-foreground">
        {distanceUnitLabel(unit)}
      </span>
    </p>
  );
  /* A post with a map image (Soc15 call 5) shows it in a box of the
     image's own ratio, its distance in a row under it. One without draws
     its route at the right, in the route's own proportions, where a lift
     card has its drawing: the figure and the route never share ground, so
     the start ring cannot land on the number. On a card under 16em, as at
     large text sizes, the route goes above the figure. */
  const renderRunLead = () => {
    if (routePreview && hasRouteMap(activity?.routeMap))
      return (
        <div className="relative rounded-t-2xl overflow-hidden border-b border-border/50">
          <RouteMapHero preview={routePreview} routeMap={activity?.routeMap} />
          {distanceFigure && (
            <div className="px-4 pt-3 pb-3">{distanceFigure}</div>
          )}
        </div>
      );
    if (!routePreview && !distanceFigure) return null;
    return (
      <div
        data-run-lead=""
        className="flex items-end gap-3 border-b border-border/50 px-4 py-3 @max-[16em]:flex-col-reverse @max-[16em]:items-stretch"
      >
        {distanceFigure && (
          <div className="min-w-0 shrink-0">{distanceFigure}</div>
        )}
        {routePreview && (
          <div className="h-[96px] min-w-0 flex-1 @max-[16em]:flex-none">
            <RouteScene preview={routePreview} beside />
          </div>
        )}
      </div>
    );
  };

  /* A load as its figure and its unit, in the reader's unit: "105" and
     "kg", or a kettlebell's whole bell in lb. */
  const loadParts = (kg: number, exerciseId?: string): LeadPart => {
    const text = formatKitLoad(kg, liftUnit, exerciseId);
    const at = text.lastIndexOf(" ");
    return { value: text.slice(0, at), unit: text.slice(at + 1) };
  };

  /* What the lift's lead says (`liftPostLead`), as figures: the load and
     its reps ("105 kg × 5"), a hold's seconds, a bodyweight set's reps, a
     circuit's rounds, or, on a post with none of those, its volume. */
  const leadParts = (): LeadPart[] | null => {
    if (lead) {
      const reps = lead.reps;
      if (lead.kind === "best") {
        const load = loadParts(lead.weightKg, lead.exerciseId);
        return reps === null
          ? [load]
          : [load, { joiner: "×", value: String(reps) }];
      }
      if (lead.timed)
        return lead.weightKg > 0
          ? [
              loadParts(lead.weightKg, lead.exerciseId),
              { joiner: "·", value: String(reps), unit: "s" },
            ]
          : [{ value: String(reps), unit: "s" }];
      return lead.weightKg > 0
        ? [
            loadParts(lead.weightKg, lead.exerciseId),
            { joiner: "×", value: String(reps) },
          ]
        : [{ value: String(reps), unit: reps === 1 ? "rep" : "reps" }];
    }
    if (circuitLead)
      return [{ value: String(circuitLead.value), unit: circuitLead.label }];
    if (volumeLeads)
      return [
        {
          value: volumeFigure(activity?.totalVolume ?? 0),
          unit: volumeLabel,
        },
      ];
    return null;
  };

  /* The lift's lead panel: the figure at the left, large, with what it
     is under it, and the drawing of that lift smaller at the right; a
     new best says so above its figure, in gold, which means a new best
     and nothing else (§14b). Beside the figure the drawing keeps to its
     own column, so a wide figure narrows it rather than running under
     it, and on a card under 16em, as at large text sizes, it goes and the
     figure has the card's width. A panel with no figure to lead with
     draws its picture alone. */
  const renderLiftLead = () => {
    const parts = leadParts();
    const art = leadArt ? (
      <img
        src={formArtCutoutUrl(leadArt)}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
        loading="lazy"
        data-lead-drawing=""
        className="exercise-drawing pointer-events-none h-full w-auto max-w-full object-contain object-right-bottom"
      />
    ) : leadMuscles ? (
      <MiniMuscleFigure
        categories={muscleCategories}
        className="h-full w-auto max-w-full"
      />
    ) : null;
    if (!parts && !art) return null;
    if (!parts)
      return (
        <div className="flex h-28 justify-center border-b border-border/50 px-4 py-3">
          {art}
        </div>
      );
    const figureTone = leadIsBest ? "text-achievement-strong" : "text-lifting";
    return (
      <div
        className={cn(
          "flex items-end gap-3 border-b border-border/50 py-3",
          compactLift ? "border-t" : "px-4"
        )}
        data-lift-lead={lead?.kind ?? (circuitLead ? "circuit" : "volume")}
      >
        <div className="min-w-0 flex-1">
          {leadIsBest && (
            <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-achievement-strong">
              <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
              New best
            </p>
          )}
          {/* Under 16em of card (large text, a small phone) the figure
              steps down a size, and a unit takes a line of its own rather
              than run past the card: "12,480" over "kg volume". A number
              itself never breaks. */}
          <p
            data-lead-figure=""
            className={`flex flex-wrap items-baseline gap-x-2 text-4xl @max-[16em]:text-3xl font-extrabold font-figure leading-none ${figureTone}`}
          >
            {/* The spaces between the spans are for the words a screen
                reader reads ("105 kg × 5"); the flex gaps draw them. */}
            {parts.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && " "}
                <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                  {part.joiner && (
                    <>
                      <span className="font-sans text-xl font-semibold text-muted-foreground">
                        {part.joiner}
                      </span>{" "}
                    </>
                  )}
                  <span className="whitespace-nowrap">{part.value}</span>
                  {part.unit && (
                    <>
                      {" "}
                      <span className="font-sans text-base font-semibold text-muted-foreground">
                        {part.unit}
                      </span>
                    </>
                  )}
                </span>
              </Fragment>
            ))}
          </p>
          {lead && (
            <p
              dir="auto"
              className="mt-2 text-sm font-semibold text-foreground break-words"
            >
              {lead.exercise}
              {leadSetCount > 0 && (
                <span className="font-medium text-muted-foreground">
                  {"\u00A0· "}
                  {leadSetCount} {leadSetCount === 1 ? "set" : "sets"}
                </span>
              )}
            </p>
          )}
        </div>
        {art && (
          <div className="flex h-24 max-w-[40%] shrink-0 justify-end @max-[16em]:hidden">
            {art}
          </div>
        )}
      </div>
    );
  };

  /* The words on the post: its title, the summary older posts carry in
     its place, and the author's caption. One block for the standard and
     the hybrid card, so a caption written on a hybrid session is not
     dropped. Each wraps rather than clips: a title or caption is typed
     by a person, and one long word (a German compound, a pasted link)
     has nowhere to go at 320px otherwise. `dir="auto"` lets an Arabic or
     Hebrew title read from its own side. */
  const renderPostText = () => (
    <>
      {activityTitle && (
        <p
          dir="auto"
          className="text-base font-bold text-foreground mb-2 break-words"
        >
          {activityTitle}
        </p>
      )}

      {/* Summary line (fallback for old activities without title) */}
      {!activityTitle && feedItem.summary && (
        <p
          dir="auto"
          className="text-small text-muted-foreground mb-3 break-words"
        >
          {feedItem.summary}
        </p>
      )}

      {/* Author caption — optional note attached at share time
          via ShareComposerSheet. Sits between the title and the
          stats so it reads as the author's voice on the activity,
          separate from the auto-generated stat blocks below. */}
      {hasCaption && (
        <p
          dir="auto"
          className="text-sm text-foreground/90 whitespace-pre-wrap break-words mb-3"
        >
          {activity?.caption as string}
        </p>
      )}
    </>
  );

  /* A run's numbers: pace, time and elevation, and distance too when no
     route scene carries it. One grid for the run card and the hybrid
     card, below the author and the title on both. The hybrid card once
     drew them under its route, above the author, where they read as the
     card before's; and the run card's own copy printed the pace per km
     under a "/mi" label for anyone who uses miles. */
  const renderRunStats = () =>
    activity && (
      /* A three-column GRID, not a flex row. The row can carry FOUR
           metrics (distance + pace + time + elevation) whenever there is
           no route preview to host the distance overlay, and `flex
           gap-5` gave them no way to wrap — on a 375px screen the fourth
           went off the card. The grid wraps the overflow metric onto a
           second line and keeps the columns aligned between the two.
           Each column is at least as wide as its figure, so a long
           time ("12:34:56" at 320px) never draws over the elevation
           beside it; a short figure still takes a third. Three
           columns need about 17.5em of card, two about 14.5em; under
           that, as at large text sizes, the figures stack. */
      <div className={`grid ${STAT_COLUMNS} gap-x-3 gap-y-3 mb-3`}>
        {!distanceLeads && (
          /* Only a hybrid session with no route gets here. Its distance
               stays the largest of its figures. */
          <div className="min-w-0">
            <p className="text-2xl font-extrabold font-figure leading-none text-running whitespace-nowrap">
              {distanceValue(activity.distance || 0, unit, 2)}
            </p>
            <SectionLabel className="mt-0.5">
              {distanceUnitLabel(unit)}
            </SectionLabel>
          </div>
        )}
        <div className="min-w-0">
          <p className="text-xl font-bold font-figure leading-none text-foreground whitespace-nowrap">
            {typeof activity.avgPace === "number"
              ? paceMinSec(activity.avgPace, unit)
              : activity.avgPace || "--:--"}
          </p>
          {/* A pace posted as text is per km whatever the reader's unit,
               so it keeps its own label rather than borrowing "/mi". */}
          <SectionLabel className="mt-0.5">
            {paceUnitLabel(typeof activity.avgPace === "string" ? "km" : unit)}
          </SectionLabel>
        </div>
        {(activity.duration ?? 0) > 0 && (
          <div className="min-w-0">
            <p className="text-xl font-bold font-figure leading-none text-foreground whitespace-nowrap">
              {formatDur(activity.duration ?? 0)}
            </p>
            <SectionLabel className="mt-0.5">Time</SectionLabel>
          </div>
        )}
        {(activity.elevationGain || 0) > 0 && (
          <div className="min-w-0">
            {/* The unit is its own muted span, smaller than the
                  numeral, because this cell's caption is taken by
                  "Elevation" where its siblings' captions carry their
                  units. A space before it, as the run screens' stat grid
                  writes "342 m": nothing here is short of room (the cell
                  is at least as wide as its figure), so a glued unit
                  would be no compact variant, only the one unit on the
                  card drawn another way.

                  The Mountain icon used to be a SIBLING of this stack
                  inside a `flex gap-1`, which pushed the numeral and its
                  caption ~20px inboard of the grid column while every
                  peer cell sat flush against it. It now rides in the
                  caption, so the figures line up and the icon still
                  marks the cell. */}
            <p className="text-xl font-bold font-figure leading-none text-foreground whitespace-nowrap">
              {elevationLabel(activity.elevationGain ?? 0, unit, false)}{" "}
              <span className="font-sans text-sm font-medium text-muted-foreground">
                {elevationUnitLabel(unit)}
              </span>
            </p>
            <SectionLabel className="mt-0.5 flex items-center gap-1">
              <Mountain className="size-3 shrink-0" aria-hidden="true" />
              Elevation
            </SectionLabel>
          </div>
        )}
      </div>
    );

  // Render workout content (exercises + stats)
  const renderWorkoutContent = () =>
    activity && (
      <div className="space-y-2">
        {compactLift &&
          hasLiftStats &&
          toPost(
            <div className="space-y-2 pb-2" data-lift-summary="">
              <MetaLine size="xs" items={muscleLabels} />
              {renderLiftStats()}
            </div>,
            { focusable: !hasPostText && !liftLead }
          )}
        {/* Exercise details — the first three in a list, every one on
            the post's own page, which "+N more" opens. The post holds
            the full list, so feed viewers can save the routine.
            Rows are tappable for compare-this-lift when the payload has
            structured fields and the user isn't the author (no point
            comparing yourself to yourself). */}
        {(exercises.length > 0 || (compactLift && canSaveRoutine)) && (
          <div className="space-y-1 @max-[10em]:-mx-2">
            {shownExercises.map((ex, i) => {
              /* The summary is formatted from the row's figures when it
                 has any, so the "0kg" in old posts is fixed as it is drawn,
                 without a backfill. */
              const displaySummary = ex.summary;
              const structured = ex.structured;
              const canCompare =
                !!user?.uid && activity?.authorId !== user.uid && !!structured;
              /* BW rows are quieter than weighted rows so a list of
                 mixed bodyweight + loaded movements doesn't read with
                 the same visual weight per row — kg numbers should
                 stand out more than "BW" strings. */
              const isBodyweight = displaySummary.endsWith(" BW");
              /* Wrap beneath the name when the figures need a row of their
                 own. At large text even that row can be narrower than the
                 figures, so let the spaces break and keep the chevron. */
              const summaryClass = `ml-auto min-w-0 max-w-full text-right text-sm break-words ${
                isBodyweight
                  ? "text-muted-foreground"
                  : "text-foreground font-semibold"
              }`;
              if (!canCompare) {
                return (
                  <div
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5"
                  >
                    {/* The name wraps to a second line before it is cut:
                        beside "3 × 40 kg × 10" at larger text it read
                        "Overhead Pr…". 6em rather than 0: when the name
                        and the summary cannot share the row, the summary
                        wraps under the name instead of leaving it one
                        letter wide. */}
                    <span className="min-w-[min(6em,100%)] flex-1 @max-[10em]:basis-full line-clamp-2 break-words text-sm font-medium text-foreground">
                      {ex.name}
                    </span>
                    {ex.superset !== undefined && (
                      <SupersetTag group={ex.superset} />
                    )}
                    <span className={summaryClass}>{displaySummary}</span>
                  </div>
                );
              }
              return (
                <button
                  type="button"
                  key={i}
                  onClick={() =>
                    structured &&
                    setCompareTarget({
                      name: ex.name,
                      summary: displaySummary,
                      ...structured,
                    })
                  }
                  className="w-full min-h-[44px] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-left -mx-1 px-1 py-1 rounded-md hover:bg-muted/40 transition-colors"
                >
                  {/* Named by its words, the exercise first, then what a
                      tap does, unseen (WCAG 2.5.3, Label in Name). The
                      spaces keep the words apart in its text; the flex
                      row draws nothing for them. */}
                  <span className="min-w-[min(6em,100%)] flex-1 @max-[10em]:basis-full line-clamp-2 break-words text-sm font-medium text-foreground">
                    {ex.name}
                  </span>{" "}
                  {ex.superset !== undefined && (
                    <>
                      <SupersetTag group={ex.superset} />{" "}
                    </>
                  )}
                  {/* The chevron stays with the figures: where the row
                      wraps it was left on a line of its own. */}
                  <span className="ml-auto flex min-w-0 max-w-full items-center gap-2">
                    <span className={summaryClass}>{displaySummary}</span>
                    <ChevronRight
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="sr-only">, compare with yours</span>
                </button>
              );
            })}
            {/* The rest of the list, one quiet row that opens the post.
                Its own row height clears the touch floor, so it does not
                reach over the compare row above it. */}
            {(moreExercises > 0 || (compactLift && canSaveRoutine)) && (
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                {moreExercises > 0 && (
                  <Link
                    to={postHref}
                    className={cn(
                      "flex min-h-[44px] items-center text-sm text-muted-foreground hover:text-foreground transition-colors",
                      !compactLift && "w-full"
                    )}
                  >
                    <span>
                      <span className="font-mono tabular-nums">
                        +{moreExercises}
                      </span>{" "}
                      more{" "}
                      <span className={compactLift ? undefined : "sr-only"}>
                        {circuit
                          ? moreExercises === 1
                            ? "move"
                            : "moves"
                          : moreExercises === 1
                            ? "exercise"
                            : "exercises"}
                      </span>
                    </span>
                  </Link>
                )}
                {compactLift && canSaveRoutine && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setShowSaveRoutine(true);
                    }}
                    className="min-h-[44px] text-sm font-semibold text-foreground"
                  >
                    Save as routine
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {/* Muscle groups — internal taxonomy keys (horizontal_push, etc.)
            mapped to session-level labels via movementCategoryLabel
            (Push / Pull / Legs / Arms / Core). Multiple raw categories
            collapse to the same label (horizontal_push and
            vertical_push both → "Push"), so the labels are deduped, and
            one the title already says is left out (`muscleLabels`).
            Static facts, so one quiet line rather than chips — pills on
            this surface mean a state (the PR badge), not a fact. */}
        {!compactLift &&
          hasLiftStats &&
          toPost(
            <div className="space-y-2">
              <MetaLine size="xs" items={muscleLabels} />
              {renderLiftStats()}
            </div>,
            { focusable: isHybrid ? false : !hasPostText }
          )}
      </div>
    );

  const renderLiftStats = () =>
    activity && (
      <>
        {/* Workout volume/duration/PR count. What the lift's lead panel
            already says (a circuit's rounds, the volume where it leads,
            the one best it names) drops out here: the same
            no-double-printing rule as the run card's km. */}
        {/* A grid rather than an unconstrained flex row. Volume,
            exercises, bests and duration can all be present at once, and
            a volume like "12,480" is wide enough that four flex cells left
            the card at 375px. Three columns, as the run's figures, wrap
            the fourth onto a second line, and the grid steps to two and
            then one as the card narrows in em (STAT_COLUMNS). */}
        <div className={`grid ${STAT_COLUMNS} gap-x-3 gap-y-3`}>
          {!volumeLeads && (activity.totalVolume ?? 0) > 0 && (
            /* On a hybrid card the volume is the lift's lead figure, as
               the distance is the run's. On a lift card the lead panel
               holds the largest figure, so the volume is one of the
               figures under it. */
            <div className="min-w-0">
              <p
                className={`font-figure leading-none whitespace-nowrap ${
                  isHybrid || (compactLift && !leadIsBest)
                    ? "text-2xl font-extrabold text-lifting"
                    : "text-xl font-bold text-foreground"
                }`}
              >
                {volumeFigure(activity.totalVolume ?? 0)}
              </p>
              <SectionLabel className="mt-0.5">{volumeLabel}</SectionLabel>
            </div>
          )}
          {showExerciseCount && (
            <div className="min-w-0">
              <p className="text-xl font-bold font-figure leading-none text-foreground whitespace-nowrap">
                {exerciseCount}
              </p>
              <SectionLabel className="mt-0.5">
                {circuit
                  ? exerciseCount === 1
                    ? "move"
                    : "moves"
                  : exerciseCount === 1
                    ? "exercise"
                    : "exercises"}
              </SectionLabel>
            </div>
          )}
          {bestsBeyondLead > 0 && (
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <Trophy
                  className="size-4 shrink-0 text-achievement"
                  aria-hidden="true"
                />
                <p className="text-xl font-bold font-figure leading-none text-achievement-strong whitespace-nowrap">
                  {prCount}
                </p>
              </div>
              <SectionLabel className="mt-0.5">
                {prCount === 1 ? "Best" : "Bests"}
              </SectionLabel>
            </div>
          )}
          {/* A hybrid card's run stats above already carry the time, and
              a circuit that leads with its minutes has said them. */}
          {!isHybrid && !circuitMinutesLead && (activity.duration ?? 0) > 0 && (
            <div className="min-w-0">
              <p className="text-xl font-bold font-figure leading-none text-foreground whitespace-nowrap">
                {Math.round((activity.duration ?? 0) / 60)}
              </p>
              <SectionLabel className="mt-0.5">min</SectionLabel>
            </div>
          )}
        </div>
      </>
    );

  const liftLead =
    isLift && (!compactLift || leadIsBest) ? renderLiftLead() : null;
  const photoFacts = [
    isRun && activity?.distance ? distanceLabel(activity.distance, unit) : null,
    isRun && typeof activity?.avgPace === "number" && activity.avgPace > 0
      ? paceMinSec(activity.avgPace, unit) + " " + paceUnitLabel(unit)
      : null,
    activity?.duration ? formatDur(activity.duration) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // Feed uses only the participant's own photos. On the full post the
  // map and gallery stay separate, including any privacy-filtered route.
  const photoLead = !!onBookmark && isRun && !isHybrid && photos.length > 0;
  const runLead = isRun && !isHybrid && !photoLead ? renderRunLead() : null;

  if (removed) return null;

  return (
    /* A query container: the rows inside lay themselves out by the
       card's width in em, so they follow the text size as well as the
       screen. At double text a 393px phone's card is 11em wide, and rows
       sized for 22em squeezed the author's name to nothing. */
    <article
      aria-labelledby={nameId}
      className={cn(
        "relative @container bg-card rounded-2xl surface-flat touch-manipulation",
        menu.open ? "overflow-visible z-10" : "overflow-hidden"
      )}
    >
      {/* Hybrid card: the run's distance and route on top, then its
          content, as the run card. */}
      {isHybrid ? (
        <>
          {routePreview && toPost(renderRunLead(), { focusable: false })}
          <div className="p-4 pb-0">
            {renderAuthorRow(
              <p className="text-small text-muted-foreground whitespace-nowrap @max-[14em]:whitespace-normal">
                {timeAgo}
              </p>
            )}
            {toPost(
              <>
                {renderPostText()}
                {renderRunStats()}
              </>,
              { focusable: true }
            )}
            <div className="row-divider mb-3 [--row-end:0px]" />
            <div className="mb-3">{renderWorkoutContent()}</div>
          </div>
        </>
      ) : (
        <>
          {/* Standard run card: the distance on top, with the route
              beside it; standard lift card: what the person did on top, with the lift's drawing
              beside it, or the muscle figure where it has none. */}
          {photoLead && (
            <div className="relative">
              <PostPhotoGrid
                photos={photos}
                authorName={feedItem.authorName}
                kind="run"
                className="rounded-none"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/95 via-black/70 to-transparent px-4 pb-3 pt-14 text-white @max-[18em]:static @max-[18em]:bg-black @max-[18em]:pt-3">
                <p dir="auto" className="break-words text-h3 font-bold">
                  {activityTitle || "Run"}
                </p>
                <p className="mt-1 break-words text-sm font-semibold">
                  {photoFacts}
                </p>
              </div>
            </div>
          )}
          {runLead && toPost(runLead, { focusable: false })}
          {!compactLift && liftLead && toPost(liftLead, { focusable: false })}

          <div className="p-4">
            {renderAuthorRow(
              <div className="flex items-center gap-1 text-muted-foreground">
                {isRun ? (
                  <RunIcon className="size-3.5 text-running" />
                ) : (
                  <LiftIcon className="size-3.5 text-lifting" />
                )}
                <p className="text-small whitespace-nowrap @max-[14em]:whitespace-normal">
                  {timeAgo}
                </p>
              </div>
            )}

            {/* A run's title and numbers are one link; a lift's title is
                one, its numbers another below the exercise rows, which
                can be buttons of their own. A title alone still clears
                the 44px floor. Run stats: km lives on the hero overlay
                when the route scene rendered. */}
            {isRun
              ? (hasPostText || !!activity) &&
                toPost(
                  <>
                    {photoLead ? (
                      <div className="flex min-h-11 items-center break-words text-sm">
                        {hasCaption
                          ? (activity?.caption as string)
                          : "View run"}
                      </div>
                    ) : (
                      <>
                        {renderPostText()}
                        {renderRunStats()}
                      </>
                    )}
                  </>,
                  { focusable: true }
                )
              : hasPostText &&
                toPost(renderPostText(), {
                  focusable: true,
                  className: "flex min-h-11 flex-col justify-center",
                })}

            {compactLift && liftLead && (
              <div className="mb-3">
                {compareBest ? (
                  <button
                    type="button"
                    className="block w-full text-left"
                    onClick={() => setCompareTarget(compareBest)}
                  >
                    {liftLead}
                    <span className="sr-only">, compare with yours</span>
                  </button>
                ) : (
                  toPost(liftLead, { focusable: !hasPostText })
                )}
              </div>
            )}
            {/* Workout content */}
            {!isRun && activity && (
              <div className="mb-3">{renderWorkoutContent()}</div>
            )}

            {!activity && !feedItem.summary && (
              <p className="text-sm text-muted-foreground mb-3">Activity</p>
            )}
          </div>
        </>
      )}

      <div className="px-4 pb-4">
        {/* The author's photos (Soc15 call 2), under the session's own
            numbers and route, before what happened in it: the same place on
            the run, lift and hybrid cards, as Strava and Hevy put a post's
            photos after its stats. A tap opens them full screen. */}
        {!photoLead && photos.length > 0 && (
          <PostPhotoGrid
            photos={photos}
            authorName={feedItem.authorName}
            kind={isRun ? "run" : "workout"}
            className="mb-3"
          />
        )}

        {/* Moments (Soc15), Strava's way: a tile, a bold line and the
            figures under it, each from the post's own numbers in the
            reader's units. Gold for a best, the brand purple for the rest,
            and a first session in its sport's colour, coral on a run
            (`postMomentLines`). At large text the tile stands above the
            words, as the PR line's icon does below. */}
        {shownMoments.length > 0 && (
          <ul className="mb-3 space-y-2">
            {shownMoments.map((moment, i) => {
              const lines = postMomentLines(moment, {
                distanceUnit: unit,
                liftUnit,
                exerciseIdOf: momentExerciseId,
              });
              const Icon = MOMENT_ICONS[lines.icon];
              return (
                <li
                  key={`${moment.kind}-${i}`}
                  className="flex items-center gap-3 @max-[16em]:flex-col @max-[16em]:items-start @max-[16em]:gap-1.5"
                >
                  <span
                    aria-hidden="true"
                    data-moment-tone={lines.tone}
                    className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                      lines.tone === "best"
                        ? "bg-achievement/15 text-achievement"
                        : lines.tone === "sport"
                          ? isRun
                            ? "bg-running/15 text-running-strong"
                            : "bg-lifting/12 text-lifting-strong"
                          : "bg-primary/15 text-primary"
                    }`}
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 max-w-full flex-1 @max-[16em]:flex-none">
                    <p className="text-sm font-bold text-foreground break-words">
                      {lines.headline}
                    </p>
                    {lines.detail && (
                      <p
                        dir="auto"
                        className="text-sm text-muted-foreground break-words"
                      >
                        {lines.detail.text}
                        {lines.detail.text && lines.detail.figure ? " " : ""}
                        {lines.detail.figure && lines.detail.figure}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* The PR and challenge lines: an icon, then the words. Beside the
            icon, a large-text line can be narrower than one word, which
            then splits ("Comple/ted"). So on a card under 16em the icon
            stands above the words, which have the line's whole width and
            wrap between words; breaking inside a word is left for a string
            with nowhere else to go. */}
        {/* PR Highlight */}
        {(feedItem.prHit || activity?.prHit) && !legacyPrLeads && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl mb-3 bg-achievement/10 border border-achievement/20 @max-[16em]:flex-col @max-[16em]:items-start @max-[16em]:gap-1">
            <Trophy className="size-4 text-achievement shrink-0" />
            <p className="min-w-0 max-w-full break-words text-xs font-medium text-achievement-strong">
              New best: {feedItem.prExercise || activity?.prExercise || "lift"}{" "}
              {feedItem.prWeight || activity?.prWeight
                ? formatLoad(
                    (feedItem.prWeight || activity?.prWeight) as number,
                    liftUnit
                  )
                : ""}
            </p>
          </div>
        )}

        {/* Challenge Milestone */}
        {(feedItem.challengeMilestone || activity?.challengeMilestone) && (
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-xl mb-3 @max-[16em]:flex-col @max-[16em]:items-start @max-[16em]:gap-1"
            style={{
              background: THEME.chrome.tint,
              border: "1px solid hsl(var(--foreground) / 0.15)",
            }}
          >
            <Target
              className="size-4 shrink-0"
              style={{ color: THEME.chrome.text }}
            />
            {/* The milestone is chrome, so its words and its Target icon
                are the text colour (DS10). */}
            <p
              className="min-w-0 max-w-full break-words text-xs font-medium"
              style={{ color: "hsl(var(--primary-strong))" }}
            >
              {feedItem.challengeMilestone || activity?.challengeMilestone}
            </p>
          </div>
        )}

        {/* Actions — social bar. Divider sits at /20 (subtle hairline)
            so the action row reads as a continuation of the card
            rather than a hard split. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5 border-t border-border/20">
          {/* The mark and its count are two targets that read as one, as
              the comment beside them does: each 44px, the glyph on the
              card's own margin and the count 8px after it. */}
          <div className="-ml-[16px] flex items-center">
            <button
              type="button"
              onClick={handleHighFive}
              disabled={liked || propsSending}
              aria-busy={propsSending}
              aria-label={liked && !propsSending ? "Props given" : "Give props"}
              aria-describedby={propsContextId}
              className={cn(
                "inline-flex min-h-[44px] min-w-[44px] items-center justify-start rounded-lg pl-[16px] pr-[6px]",
                PRESS_ROUND
              )}
            >
              <span className="relative inline-flex items-center justify-center">
                {propsCelebrating && (
                  <span
                    aria-hidden="true"
                    data-props-halo=""
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-foreground ds-props-halo"
                  />
                )}
                <PropsIcon
                  filled={liked}
                  className={cn(
                    "size-[22px]",
                    liked ? "text-foreground" : "text-muted-foreground",
                    propsCelebrating && "ds-props-pop"
                  )}
                />
                {liked && !propsSending && (
                  <Check
                    aria-hidden="true"
                    strokeWidth={3}
                    className="absolute -bottom-1 -right-1 size-3.5 rounded-full bg-card text-foreground"
                  />
                )}
              </span>
              {compactLift && (
                <span className="ml-1.5 text-sm font-semibold text-foreground">
                  {liked && !propsSending ? "Props given" : "Props"}
                </span>
              )}
            </button>
            <span id={propsContextId} hidden>
              To {feedItem.authorName || "the author"} for{" "}
              {activityTitle || (isRun ? "this run" : "this workout")}
            </span>
            {kudosCount > 0 && (!compactLift || !givenBy) && (
              <button
                type="button"
                onClick={() => {
                  haptic("select");
                  handleShowKudosList();
                }}
                aria-label={`${kudosCount.toLocaleString()} ${kudosCount === 1 ? "person" : "people"} gave props, show list`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-start rounded-lg pr-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <RollingNumber value={kudosCount} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              haptic("light");
              if (onComment) onComment();
              else setShowCommentSheet(true);
            }}
            /* With a count drawn beside the icon, the name starts with
               it ("2 comments"): Voice Control is spoken to with the
               words on the screen (WCAG 2.5.3, Label in Name). On the
               post's own page the comments are already showing and a
               tap goes to the box to write one, which the name says. */
            aria-label={
              commentTotal > 0
                ? `${commentTotal.toLocaleString()} ${commentTotal === 1 ? "comment" : "comments"}` +
                  (onComment ? ", add a comment" : "")
                : onComment
                  ? "Add a comment"
                  : "View comments"
            }
            className={cn(
              "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-lg px-2 text-muted-foreground",
              PRESS_ROUND
            )}
          >
            <MessageCircle className="size-5" />
            {commentTotal > 0 && (
              <span className="text-sm font-medium">
                {commentTotal.toLocaleString()}
              </span>
            )}
          </button>
          {onBookmark && (
            <IconButton
              variant="ghost"
              aria-pressed={bookmarked}
              aria-label={bookmarked ? "Remove from saved posts" : "Save post"}
              icon={
                <Bookmark
                  className={cn(
                    "size-5 motion-safe:transition-transform motion-safe:duration-300",
                    bookmarked && "scale-110"
                  )}
                  fill={bookmarked ? "currentColor" : "none"}
                />
              }
              onClick={() => {
                haptic("light");
                onBookmark();
              }}
            />
          )}
          {canSaveRoutine && !compactLift && (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                setShowSaveRoutine(true);
              }}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-[6px] rounded-lg px-2 text-muted-foreground",
                PRESS_ROUND
              )}
            >
              <BookmarkPlus className="size-5" aria-hidden="true" />
              {/* The bookmark alone read as "save the post": the word says
                  it copies the session into your routines. */}
              <span className="text-sm font-medium">Save as routine</span>
            </button>
          )}
          {onShare && (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onShare(feedItem);
              }}
              aria-label="Share activity"
              className={cn(
                "ml-auto -mr-2.5 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-muted-foreground",
                PRESS_ROUND
              )}
            >
              <Share className="size-5" />
            </button>
          )}
        </div>

        {propsFailed && !liked && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-x-3 text-sm"
          >
            <span>Couldn’t give props.</span>
            <Button
              variant="ghost"
              className="font-semibold underline"
              onClick={handleHighFive}
            >
              Try again
            </Button>
          </div>
        )}

        {/* Who gave props (Mob2): their faces and names under the row,
            nobody either side of a block with the reader, the reader as
            "You" once they have. Opens the full list, as the count does. */}
        {givenBy && (
          <button
            type="button"
            onClick={handleShowKudosList}
            aria-expanded={showKudosList}
            className="mt-1 flex min-h-[44px] w-full items-center gap-2 text-left text-xs text-muted-foreground hover:text-foreground"
          >
            <span aria-hidden="true" className="flex shrink-0 -space-x-[3px]">
              {givers.map((g) => (
                <BlockAwareAvatar
                  key={g.uid}
                  uid={g.uid}
                  photoURL={g.photoURL}
                  displayName={g.name === "You" ? profile?.displayName : g.name}
                  size="xs"
                  className="ring-2 ring-card"
                />
              ))}
            </span>
            <span dir="auto" className="min-w-0 break-words">
              {givenBy}
            </span>
          </button>
        )}

        {/* Kudos list popup */}
        {showKudosList && (
          <div className="mt-2 p-3 rounded-xl bg-muted space-y-2 chip-edge">
            <SectionLabel>Props from</SectionLabel>
            {kudosLoading ? (
              <div className="flex items-center justify-center py-2">
                <Spinner size="sm" variant="primary" label="Loading props" />
              </div>
            ) : kudosError ? (
              <p className="text-xs text-muted-foreground py-1">
                Couldn’t load props right now. Try again.
              </p>
            ) : kudosUsers.filter((u) => !blocked.has(u.userId)).length ===
              0 ? (
              <p className="text-xs text-muted-foreground py-1">
                No props yet.
              </p>
            ) : (
              /* Nobody either side of a block with you, as in the
                 comments below. */
              kudosUsers
                .filter((u) => !blocked.has(u.userId))
                .map((u) => (
                  <ProfileLink
                    key={u.userId}
                    uid={u.userId}
                    className="flex min-h-[44px] items-center gap-2 hover:underline"
                  >
                    <BlockAwareAvatar
                      uid={u.userId}
                      photoURL={u.photoURL}
                      displayName={u.userName}
                      size="sm"
                    />
                    <span
                      dir="auto"
                      className="min-w-0 truncate text-left text-xs font-medium text-foreground"
                    >
                      {u.userName}
                    </span>
                  </ProfileLink>
                ))
            )}
          </div>
        )}
      </div>

      {/* Comment bottom sheet, unless the comments are on the page. */}
      {!onComment && commentSheetMounted && (
        <CommentSheet
          activityId={feedItem.activityId}
          activityAuthorId={activity?.authorId as string | undefined}
          open={showCommentSheet}
          onOpenChange={setShowCommentSheet}
          commentCount={commentTotal}
          post={{
            title:
              activityTitle || feedItem.summary || (isRun ? "Run" : "Workout"),
            hasPhoto: photos.length > 0,
            meta: photoFacts,
          }}
          quickChips={chips}
          onCountChange={(delta) => setCommentDelta((d) => d + delta)}
        />
      )}

      {/* Save-as-routine sheet — only mounts when the gate above
          said the activity is eligible AND the user has tapped the
          bookmark icon. Defaults the routine name to the source
          workout's display name; user can rename inside the sheet. */}
      {canSaveRoutine && showSaveRoutine && (
        <SaveRoutineSheet
          open={showSaveRoutine}
          onClose={() => setShowSaveRoutine(false)}
          defaultName={
            (activity?.workoutName
              ? (generatedDayType(activity.workoutName as string) ??
                (activity.workoutName as string))
              : undefined) ||
            activityTitle ||
            "Saved routine"
          }
          sourceActivityId={feedItem.activityId}
          sourceAuthorId={(activity?.authorId as string) || ""}
          sourceAuthorName={feedItem.authorName || "Athlete"}
          sourceWorkoutName={activity?.workoutName as string | undefined}
          exercises={routineExercises}
        />
      )}

      {/* Compare-this-lift sheet (PR 4.5) — opens when the user taps
          a tappable exercise row above. compareTarget being non-null
          drives both open state and content. */}
      {compareTarget && (
        <ExerciseCompareSheet
          open={compareTarget !== null}
          onClose={() => setCompareTarget(null)}
          exerciseName={compareTarget.name}
          authorSummary={compareTarget.summary}
          authorSetCount={compareTarget.setCount}
          authorTargetReps={compareTarget.targetReps}
          authorTargetWeightKg={compareTarget.targetWeightKg}
        />
      )}

      {/* Report Modal */}
      {showReport && (
        <ReportModal
          targetType="activity"
          targetId={feedItem.activityId}
          targetAuthorUid={feedItem.authorId}
          onClose={() => setShowReport(false)}
        />
      )}

      {/* Delete Own Post Confirm */}
      <ConfirmDialog
        open={showDeleteConfirm}
        title="Remove this post?"
        description="This removes the shared post from Social. Your saved session in History stays untouched."
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          setShowDeleteConfirm(false);
          if (!user || feedItem.authorId !== user.uid) return;
          haptic("medium");
          try {
            await deleteDocGuarded(doc(db, "activities", feedItem.activityId));
            setRemoved(true);
            toast.success("Post removed");
            onDeleted?.(feedItem.activityId);
          } catch {
            toast.error("Couldn’t remove the post. Try again.");
          }
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Block Confirm */}
      <ConfirmDialog
        open={showBlockConfirm}
        title="Block this user?"
        description={BLOCK_DIALOG_DESCRIPTION}
        confirmLabel="Block"
        destructive
        onConfirm={async () => {
          setShowBlockConfirm(false);
          if (!user || !activity?.authorId) return;
          haptic("heavy");
          try {
            await blockUser(user.uid, activity.authorId as string);
            // Push the new uid into the shared useBlockedUsers cache so
            // every subscriber (Social.tsx feed filters, suggested
            // people, etc.) sees the block immediately. Without this,
            // the user would write to Firestore but their feed kept
            // showing the blocked user's posts until the next refresh.
            addBlocked(activity.authorId as string);
            toast.success(`Blocked ${feedItem.authorName}`);
          } catch {
            toast.error(`Couldn’t block ${feedItem.authorName}. Try again.`);
          }
        }}
        onCancel={() => setShowBlockConfirm(false)}
      />
    </article>
  );

  /* The author's avatar, name and time, which open their profile, with
     Follow and the menu at the row's end. A card 18em wide or more keeps
     the name on one line beside the avatar, ending in an ellipsis if it
     must. Narrower, as at large text sizes, the name wraps instead, and
     a name too long to sit beside the avatar goes under it, with the
     row's whole width: beside it, the name would be cut to its first
     letters ("Ale…"). One row for the standard and the hybrid card. */
  function renderAuthorRow(time: ReactNode) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2 @max-[18em]:items-start">
        <Link
          to={`/user/${feedItem.authorId}`}
          className="flex items-center gap-3 flex-1 min-w-[min(8em,100%)] @max-[18em]:flex-wrap @max-[18em]:gap-y-2"
        >
          <Avatar
            photoURL={feedItem.authorPhotoURL}
            displayName={feedItem.authorName}
            size="lg"
          />
          <div className="flex-1 min-w-0 @max-[18em]:flex-auto @max-[18em]:max-w-full">
            <p
              id={nameId}
              role="heading"
              aria-level={headingLevel}
              dir="auto"
              className="text-left text-sm font-semibold truncate break-words text-foreground @max-[18em]:whitespace-normal"
            >
              {fresh && (
                <span className="mr-2 inline-block size-2 rounded-full bg-lifting">
                  <span className="sr-only">New post</span>
                </span>
              )}
              {feedItem.authorName}
            </p>
            {time}
          </div>
        </Link>
        {renderAuthorActions()}
      </div>
    );
  }

  /* Follow and the menu, kept together. The name beside them keeps at
     least 8em; when the row cannot also hold these, they take a line of
     their own at its end rather than squeezing the name out. */
  function renderAuthorActions() {
    const menu = renderMenuButton();
    if (!showFollow && !menu) return null;
    return (
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {showFollow && (
          <InlineFollow
            targetUid={feedItem.authorId}
            targetName={feedItem.authorName}
          />
        )}
        {menu}
      </div>
    );
  }

  function renderMenuButton() {
    if (!user) return null;
    const isOwnPost = (activity?.authorId ?? feedItem.authorId) === user.uid;
    return (
      <div className="relative">
        <IconButton
          {...menu.buttonProps}
          onClick={() => {
            haptic("light");
            menu.buttonProps.onClick();
          }}
          aria-label="More options"
          icon={<MoreHorizontal />}
        />
        {menu.open && (
          <>
            <div
              className="fixed inset-0 z-10"
              role="presentation"
              aria-hidden="true"
              onClick={menu.close}
            />
            {/* The menu grows from the ⋯ above its right edge, so it reads
                as that button's, over 150 ms on the arriving curve; it
                closes at once, as it was asked to. Under Reduce Motion
                the transition is taken out (animations.css) and it is
                simply there. */}
            <div
              {...menu.menuProps}
              className="absolute right-0 top-full mt-1 z-20 w-44 origin-top-right rounded-xl border border-transparent dark:border-border bg-card py-1 elevated-shadow transition-[opacity,transform] duration-150 ease-out starting:opacity-0 starting:[transform:scale(0.96)]"
            >
              {isOwnPost ? (
                <button
                  type="button"
                  {...menu.itemProps}
                  onClick={menu.choose(() => {
                    haptic("warning");
                    setShowDeleteConfirm(true);
                  })}
                  className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 text-sm text-destructive-strong hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
                >
                  <Trash2 className="size-4" />
                  Remove post
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    {...menu.itemProps}
                    onClick={menu.choose(() => {
                      haptic("light");
                      setShowReport(true);
                    })}
                    className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
                  >
                    <Flag className="size-4 text-muted-foreground" />
                    Report activity
                  </button>
                  <button
                    type="button"
                    {...menu.itemProps}
                    onClick={menu.choose(() => {
                      haptic("warning");
                      setShowBlockConfirm(true);
                    })}
                    className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 text-sm text-destructive-strong hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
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
    );
  }
}

export default memo(ActivityCard);
