import { TrendingUp, TrendingDown, Minus, ChevronRight } from "lucide-react";
import SectionLabel from "@/components/ui/SectionLabel";
import { useUid } from "@/lib/auth";
import { useUserPRMap } from "@/hooks/useUserPRMap";
import { epley1RMExact } from "@/lib/analytics";
import {
  getRepBucket,
  repBucketLabel,
  type ExercisePR,
} from "@/lib/prTracking";
import { THEME } from "@/lib/theme";
import { formatDayMonth, formatSigned } from "@/utils/formatters";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { formatLoad, liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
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

/* A delta is neutral, as TrajectoryCard's is: its arrow and sign say which
   way (DS10: coral means running, green is a tick). Matched is muted. */
function deltaColor(delta: number) {
  return delta === 0 ? "hsl(var(--muted-foreground))" : THEME.chrome.text;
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

  const displayDelta =
    !isBodyweight &&
    yourPR &&
    yourPR.reps !== authorTargetReps &&
    e1rmDelta !== null
      ? e1rmDelta
      : delta;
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
      <div className="overflow-y-auto min-h-0 px-5 pb-5 pt-3 space-y-4">
        {/* Their set */}
        <div className="rounded-xl bg-muted/50 px-3.5 py-3">
          <SectionLabel>Their set</SectionLabel>
          <p className="text-sm font-mono tabular-nums text-foreground mt-1">
            {authorSummary ||
              (isBodyweight
                ? `${authorSetCount} × ${authorTargetReps} reps`
                : `${authorSetCount} sets, ${formatLoad(authorTargetWeightKg, liftUnit)} × ${authorTargetReps}`)}
          </p>
        </div>

        {/* Your best */}
        {loading && (
          <div className="rounded-xl bg-muted/50 px-3.5 py-3 flex items-center gap-2">
            <Spinner size="xs" variant="muted" label="Looking up your best" />
            <span className="text-xs text-muted-foreground">
              Looking up your best…
            </span>
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-xl bg-muted/50 px-3.5 py-3 space-y-2"
          >
            <p className="text-xs text-muted-foreground">
              Couldn’t load your history. Check your connection and try again.
            </p>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        )}

        {!loading && !error && !yourPR && (
          <div className="rounded-xl bg-muted/50 px-3.5 py-3">
            <SectionLabel>Your best</SectionLabel>
            <p className="text-sm text-muted-foreground mt-1">
              Log this exercise to see your record here.
            </p>
          </div>
        )}

        {!loading && !error && yourPR && (
          <>
            <div className="rounded-xl bg-muted/50 px-3.5 py-3">
              <SectionLabel>Your best</SectionLabel>
              <div className="flex items-baseline justify-between mt-1">
                <p className="text-sm font-mono tabular-nums text-foreground">
                  {isBodyweight || yourPR.weight <= 0
                    ? `${yourPR.reps} reps`
                    : `${formatLoad(yourPR.weight, liftUnit)} × ${yourPR.reps}`}
                </p>
                <p className="text-xs text-muted-foreground font-mono tabular-nums">
                  {formatDate(yourPR.date)}
                </p>
              </div>
              {yourE1rm !== null && (
                <p className="text-xs text-muted-foreground font-mono tabular-nums mt-1">
                  Est. 1RM {formatLoad(Math.round(yourE1rm), liftUnit)}
                </p>
              )}
            </div>

            {/* Delta chip — purely informative; no failure-state
                    framing because being below someone else's lift
                    isn't a regression. */}
            <div
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl"
              style={{
                background:
                  Math.round(displayDelta * 10) === 0
                    ? "hsl(var(--muted-foreground) / 0.08)"
                    : THEME.chrome.tint,
                color: deltaColor(Math.round(displayDelta * 10)),
              }}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <p className="text-xs font-semibold font-mono tabular-nums">
                {Math.round(displayDelta * 10) === 0
                  ? "Matched"
                  : isBodyweight
                    ? `${formatSigned(delta, 0)} ${Math.abs(delta) === 1 ? "rep" : "reps"} vs them`
                    : yourPR.reps !== authorTargetReps && e1rmDelta !== null
                      ? `${formatSigned(liftVolumeIn(e1rmDelta, liftUnit), 1)} ${liftUnitLabel(liftUnit)} est. 1RM vs them`
                      : `${formatSigned(liftVolumeIn(delta, liftUnit), 1)} ${liftUnitLabel(liftUnit)} vs them`}
              </p>
            </div>
          </>
        )}

        <ProfileLink
          to={`/history/exercise/${encodeURIComponent(exerciseName)}`}
          onClick={onClose}
          className="flex items-center justify-between min-h-[44px] px-3.5 rounded-xl bg-muted/50 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <span>View lift history</span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </ProfileLink>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] py-3 rounded-xl bg-muted chip-edge text-foreground text-sm font-medium transition-transform active:scale-[0.98]"
        >
          Close
        </button>
      </div>
    </BottomSheet>
  );
}
