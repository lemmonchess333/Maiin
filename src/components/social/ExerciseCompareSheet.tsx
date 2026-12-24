import { TrendingUp, TrendingDown, Minus, ChevronRight } from "lucide-react";
import { useUid } from "@/lib/auth";
import { useUserPRMap } from "@/hooks/useUserPRMap";
import { epley1RMExact } from "@/lib/analytics";
import {
  getRepBucket,
  repBucketLabel,
  type ExercisePR,
} from "@/lib/prTracking";
import { formatDayMonth, formatSigned, withSign } from "@/utils/formatters";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { formatLoad, liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import type { LiftUnit } from "@/lib/liftLoad";
import { cn } from "@/lib/utils";
import ProfileLink from "@/components/social/ProfileLink";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Exercise name as posted on the activity card. */
  exerciseName: string;
  /** Author's set details from the activity payload. */
  authorSummary: string;
  authorSetCount: number;
  authorTargetReps: number;
  authorTargetWeightKg: number;
}

/* The card's rows. The figure drops under its label, still at the right,
   where larger text leaves no room beside it. */
const ROW =
  "row-divider flex min-h-[48px] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2.5 [--row-end:0px]";
const LABEL = "text-sm text-muted-foreground";
const FIGURE = "ml-auto text-right text-sm font-semibold text-foreground";

/** "+15 kg", "−2.5 kg": to a tenth, and no tenth on a whole number. */
function loadGap(kg: number, unit: LiftUnit): string {
  const gap = Math.round(liftVolumeIn(kg, unit) * 10) / 10;
  return `${withSign(gap, String(Math.abs(gap)))} ${liftUnitLabel(unit)}`;
}

function formatDate(iso: string): string {
  // YYYY-MM-DD → "28 Mar" via the canonical helper. The previous inline
  // toLocaleDateString passed no locale, so it followed the device and
  // rendered "Mar 28" on a US phone; date strings come from workout docs
  // which we always write as local YYYY-MM-DD.
  const d = new Date(iso + "T12:00:00");
  return formatDayMonth(d);
}

/** Look up an exercise in the user's PR map by exact name first, then
 *  case-insensitive trimmed match so minor casing differences still match. */
function findExerciseBuckets(
  prMap: ReturnType<typeof useUserPRMap>["prMap"],
  exerciseName: string
) {
  if (!prMap) return null;
  if (prMap[exerciseName]) return prMap[exerciseName];
  const key = exerciseName.trim().toLowerCase();
  for (const [name, buckets] of Object.entries(prMap)) {
    if (name.trim().toLowerCase() === key) return buckets;
  }
  return null;
}

/**
 * Compare-this-lift sheet (PR 4.5).
 *
 * Opens when a user taps an exercise row inside a workout activity
 * card. Surfaces their best lift in the same rep range alongside the
 * author's set so they can answer "how do I stack up?" without
 * leaving the feed.
 */
export default function ExerciseCompareSheet({
  open,
  onClose,
  exerciseName,
  authorSummary,
  authorSetCount,
  authorTargetReps,
  authorTargetWeightKg,
}: Props) {
  const uid = useUid();
  // Lift18: both sets in the reader's unit; both are stored in kg.
  const liftUnit = useLiftUnit();
  const { prMap, loading, error, retry } = useUserPRMap(open ? uid : null);

  const isBodyweight = authorTargetWeightKg <= 0;
  const bucket = getRepBucket(authorTargetReps);
  const exerciseBuckets = findExerciseBuckets(prMap, exerciseName);
  const yourPR: ExercisePR | null = exerciseBuckets?.[bucket] ?? null;

  // Compare reps for bodyweight movements (avoiding a bogus "Matched" on
  // 0 - 0 kg) and estimated 1RM for weighted lifts when both have weight
  // and reps, falling back to raw weight when reps match.
  const delta = yourPR
    ? isBodyweight
      ? yourPR.reps - authorTargetReps
      : yourPR.weight - authorTargetWeightKg
    : 0;
  const yourE1rm =
    yourPR && !isBodyweight && yourPR.weight > 0 && yourPR.reps > 0
      ? epley1RMExact(yourPR.weight, yourPR.reps)
      : null;
  const authorE1rm =
    !isBodyweight && authorTargetWeightKg > 0 && authorTargetReps > 0
      ? epley1RMExact(authorTargetWeightKg, authorTargetReps)
      : null;
  const e1rmDelta =
    yourE1rm !== null && authorE1rm !== null ? yourE1rm - authorE1rm : null;

  const byE1rm =
    !isBodyweight &&
    yourPR !== null &&
    yourPR.reps !== authorTargetReps &&
    e1rmDelta !== null;
  const displayDelta = byE1rm ? (e1rmDelta ?? 0) : delta;
  const matched = Math.round(displayDelta * 10) === 0;
  const Icon =
    displayDelta > 0 ? TrendingUp : displayDelta < 0 ? TrendingDown : Minus;

  const handleOpenChange = (next: boolean) => {
    if (!next) onClose();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={exerciseName}
      description={`Comparing best at ${repBucketLabel(bucket).toLowerCase()}`}
    >
      <div className="overflow-y-auto min-h-0 px-[16px] pb-5 pt-3 space-y-4">
        {/* One card, the two sets as its rows with their figures in one
            column, so they read down against each other; then the gap, then
            the way to the lift's history. */}
        <div className="rounded-2xl bg-card px-4 surface-flat">
          <div className={ROW}>
            <p className={LABEL}>Their set</p>
            <p className={FIGURE}>
              {authorSummary ||
                (isBodyweight
                  ? `${authorSetCount} × ${authorTargetReps} reps`
                  : `${authorSetCount} sets, ${formatLoad(authorTargetWeightKg, liftUnit)} × ${authorTargetReps}`)}
            </p>
          </div>

          {loading && (
            <div className={cn(ROW, "justify-start")}>
              <Spinner size="xs" variant="muted" label="Looking up your best" />
              <span className="text-sm text-muted-foreground">
                Looking up your best…
              </span>
            </div>
          )}

          {!loading && error && (
            <div role="alert" className={cn(ROW, "py-3")}>
              <p className="min-w-[min(12em,100%)] flex-1 text-sm text-muted-foreground">
                Couldn’t load your history. Check your connection and try again.
              </p>
              <Button variant="secondary" onClick={retry}>
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && !yourPR && (
            <div className={ROW}>
              <p className={LABEL}>Your best</p>
              <p className="text-sm text-muted-foreground">
                Log this exercise to see your record here.
              </p>
            </div>
          )}

          {!loading && !error && yourPR && (
            <>
              <div className={ROW}>
                <div className="min-w-0">
                  <p className={LABEL}>Your best</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(yourPR.date)}
                  </p>
                </div>
                <div className="ml-auto text-right">
                  <p className={FIGURE}>
                    {isBodyweight || yourPR.weight <= 0
                      ? `${yourPR.reps} reps`
                      : `${formatLoad(yourPR.weight, liftUnit)} × ${yourPR.reps}`}
                  </p>
                  {yourE1rm !== null && (
                    <p className="text-xs text-muted-foreground">
                      Est. 1RM {formatLoad(Math.round(yourE1rm), liftUnit)}
                    </p>
                  )}
                </div>
              </div>

              {/* The gap, for information: below someone else's lift is not a
                  setback, so it takes no colour of its own. */}
              <p
                className={cn(
                  ROW,
                  "justify-start gap-2 text-sm font-semibold",
                  matched ? "text-muted-foreground" : "text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {matched
                  ? "Matched"
                  : isBodyweight
                    ? `${formatSigned(delta, 0)} ${Math.abs(delta) === 1 ? "rep" : "reps"} vs them`
                    : byE1rm
                      ? `${loadGap(e1rmDelta ?? 0, liftUnit)} est. 1RM vs them`
                      : `${loadGap(delta, liftUnit)} vs them`}
              </p>
            </>
          )}

          <ProfileLink
            to={`/history/exercise/${encodeURIComponent(exerciseName)}`}
            onClick={onClose}
            className={cn(ROW, "text-sm font-medium text-foreground")}
          >
            <span>View lift history</span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </ProfileLink>
        </div>

        <Button variant="secondary" on="page" fullWidth onClick={onClose}>
          Close
        </Button>
      </div>
    </BottomSheet>
  );
}
