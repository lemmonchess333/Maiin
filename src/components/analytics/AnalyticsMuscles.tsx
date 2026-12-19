import { ChevronRight } from "lucide-react";
import { cardClasses } from "@/components/ui/cardClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import { haptic } from "@/lib/haptic";
import {
  JUDGEMENT_MUSCLE_LABEL,
  type JudgementMuscle,
} from "@/features/program/volumeModel";
import type { MuscleWeekVolume } from "@/lib/performedVolume";
import { muscleWeekRegions } from "@/lib/muscleMapRegions";
import {
  MUSCLE_WEEK_TITLE,
  muscleWeekView,
  rangeText,
  setsCount,
  setsText,
} from "@/lib/muscleReadings";

/** Muscles listed beside the small figures. */
const LISTED = 4;

/**
 * The overview's muscles card (DS3; Hist7 call 3): Lifting's muscle card
 * small. Its line and figures are the Lifting card's, the same weeks
 * judged the same way, beside four muscles: the ones below their range
 * first, then the most sets. The whole card opens the Lifting page, which
 * holds every muscle, its bar and its recovery.
 *
 * It is the first card under the overview's "Muscles and form" heading
 * (owner, 28 November 2026), so its name is the card's own title, as
 * Fitness and form's is, and the heading on the page names the group.
 */
export default function AnalyticsMuscles({
  rows,
  weeks,
  firstWeek,
  soFar,
  onOpen,
}: {
  rows: readonly MuscleWeekVolume[];
  weeks: number;
  firstWeek: boolean;
  soFar: readonly { muscle: JudgementMuscle; sets: number }[];
  onOpen: () => void;
}) {
  const view = muscleWeekView({ rows, weeks, firstWeek, soFar });
  if (view.state === "none" || view.state === "waiting") return null;
  /* Nothing lifted in the weeks judged: the Lifting page says so; the
     overview leaves the card out, as it did a range with no sets. */
  if (view.state !== "soFar" && !view.rows.some((r) => r.setsPerWeek > 0))
    return null;

  const listed: { muscle: JudgementMuscle; figure: string }[] =
    view.state === "soFar"
      ? view.trained.map(({ muscle, sets }) => ({
          muscle,
          figure: setsCount(sets),
        }))
      : [
          ...(view.state === "judged" ? view.below : []),
          ...[...view.rows]
            .filter((r) => view.state !== "judged" || r.status !== "low")
            .sort((a, b) => b.setsPerWeek - a.setsPerWeek),
        ].map((r) => ({
          muscle: r.muscle,
          figure: `${setsText(r.setsPerWeek)} of ${rangeText(r.landmark)}`,
        }));

  return (
    <section aria-label={MUSCLE_WEEK_TITLE}>
      <button
        type="button"
        onClick={() => {
          haptic("select");
          onOpen();
        }}
        className={cardClasses({
          tone: "flat",
          className:
            "block w-full text-left transition-transform motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        })}
      >
        <span className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-foreground">
          <span>{MUSCLE_WEEK_TITLE}</span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
        <span
          className="block text-sm font-semibold text-pretty text-foreground"
          data-testid="muscle-week-line"
        >
          {view.line}
        </span>
        {/* The figures are a fixed 124px; the list beside them keeps at
            least 9em and moves under them when it cannot, rather than
            cutting "Chest" to "C" at large text. */}
        <span className="mt-3 flex flex-wrap items-center gap-4">
          <MuscleFigures
            regions={muscleWeekRegions(view)}
            label={
              view.state === "judged"
                ? "Each muscle against its range"
                : "The muscles trained"
            }
            size="compact"
            testIdPrefix="muscle-week"
          />
          <span className="min-w-[min(100%,9em)] flex-1 space-y-2">
            {listed.slice(0, LISTED).map(({ muscle, figure }) => (
              <span
                key={muscle}
                className="flex items-baseline justify-between gap-2 text-sm"
              >
                <span className="truncate text-foreground">
                  {JUDGEMENT_MUSCLE_LABEL[muscle]}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  <InlineNumerals>{figure}</InlineNumerals>
                </span>
              </span>
            ))}
          </span>
        </span>
      </button>
    </section>
  );
}
