import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Share2, Sparkles, Trophy } from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  distanceLabel,
  distanceValue,
  finishTimeLabel,
  storedKmLabel,
} from "@/lib/runLabels";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useWeeklyReview, reviewViewedKey } from "@/hooks/useWeeklyReview";
import {
  formatWeekRange,
  type WeekBest,
  type WeeklyReview as Review,
} from "@/lib/weeklyReviewViewModel";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { retireReviewReminder } from "@/hooks/useReviewReminder";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth, withSign } from "@/utils/formatters";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { runPoseUrl } from "@/lib/runPoses";
import { categoryFigureUri } from "@/lib/muscleFigureSvg";
import { getExerciseById } from "@/lib/exercises";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import WeekAheadEnding from "@/components/review/WeekAheadEnding";
import RecapStory, { type RecapSlide } from "@/components/review/RecapStory";
import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import StatRow from "@/components/review/StatRow";
import RecapWeek from "@/components/review/RecapWeek";
import ProMonthCard from "@/components/review/ProMonthCard";
import { useProMonthReport } from "@/hooks/useProReport";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import {
  bodyWeightRateUnit,
  formatWeightInUnit,
  resolveBodyWeightUnit,
} from "@/lib/weightUnits";
import {
  formatLoad,
  liftUnitLabel,
  liftVolumeIn,
  loadIn,
} from "@/lib/liftLoad";
import { haptic } from "@/lib/haptic";

/** How long the recap's counts take: the Food ring's count, not the
 *  counter's slower default, so they land before the eye moves on. */
const COUNT_SECONDS = 0.6;

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** "2 of 3 lifts and 2 runs": the planned count only where a plan exists. */
function sessionsCaption(training: NonNullable<Review["training"]>): string {
  const parts: string[] = [];
  const { lifts, runs } = training;
  if (lifts) {
    parts.push(
      `${lifts.done}${lifts.planned !== null ? ` of ${lifts.planned}` : ""} ${plural(lifts.planned ?? lifts.done, "lift", "lifts")}`
    );
  }
  if (runs) {
    parts.push(
      `${runs.count}${runs.planned !== null ? ` of ${runs.planned}` : ""} ${plural(runs.planned ?? runs.count, "run", "runs")}`
    );
  }
  const total = (lifts?.done ?? 0) + (runs?.count ?? 0);
  return `${plural(total, "session", "sessions")}, ${parts.join(" and ")}`;
}

function YourWeek({
  review,
  next,
  nextLabel,
  onOpenPhotos,
  onShare,
}: {
  review: Review;
  next: () => void;
  nextLabel: string;
  onOpenPhotos: (() => void) | null;
  /** Share the week as a card. Null when there is no training to show. */
  onShare: (() => void) | null;
}) {
  const { profile } = useAuth();
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const weightUnit = resolveBodyWeightUnit(profile?.preferredWeightUnit);
  const weightRateUnit = bodyWeightRateUnit(weightUnit);
  const { training, nutrition, body, headline, firstDays } = review;
  const pictured = !!training && training.days.length === 7;
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-start justify-between gap-3">
        {/* The week the account began is reviewed from that day: "Your
            first 3 days", and food out of those days, not seven. */}
        <h2 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground">
          {firstDays
            ? firstDays.count === 1
              ? "Your first day"
              : `Your first ${firstDays.count} days`
            : "Your week"}
        </h2>
        {/* The week as a share card. It was the "Build recap" card at the
            top of the Social feed, which pushed every post down; the
            recap is where a finished week is looked at. */}
        {onShare && (
          <IconButton
            aria-label="Share your week"
            icon={<Share2 />}
            variant="ghost"
            onClick={onShare}
          />
        )}
      </div>
      {/* The week's seven days lead the slide, above its counts (owner,
          29 November 2026). With the picture there, the counts step down
          a size, so the slide's button stays on the first screen. */}
      {pictured && (
        <div className="mt-5">
          <RecapWeek days={training.days} />
        </div>
      )}
      <div className={pictured ? "mt-5 space-y-4" : "mt-6 space-y-6"}>
        {training && (training.lifts || training.runs) && (
          <StatRow
            compact={pictured}
            /* The week's three counts count up as the recap opens (DS3):
               the moment the numbers are the news. Plain text under
               Reduce Motion, from the first paint. */
            value={
              <AnimatedNumber
                value={
                  (training.lifts?.done ?? 0) + (training.runs?.count ?? 0)
                }
                duration={COUNT_SECONDS}
              />
            }
            caption={sessionsCaption(training)}
          >
            {/* Against the week before, on a week up or level only: a
                week down says nothing (§14n rule 47, Streak1). */}
            {training.moreThanWeekBefore !== null && (
              <p data-week-before className="mt-1 text-sm text-foreground">
                {training.moreThanWeekBefore === 0 ? (
                  "As many as the week before"
                ) : (
                  <>
                    <span className="font-mono tabular-nums">
                      {training.moreThanWeekBefore}
                    </span>{" "}
                    more than the week before
                  </>
                )}
              </p>
            )}
          </StatRow>
        )}
        {training?.lifts && (
          <StatRow
            compact={pictured}
            job="lifting"
            value={
              <AnimatedNumber
                value={liftVolumeIn(training.lifts.tonnageKg, liftUnit)}
                duration={COUNT_SECONDS}
              />
            }
            caption={`${liftUnitLabel(liftUnit)} lifted`}
          />
        )}
        {training?.runs && (
          <StatRow
            compact={pictured}
            job="running"
            /* Stored KILOMETRES, shown in the reader's unit at every
               step of the count. */
            value={
              <AnimatedNumber
                value={training.runs.km}
                format={(km) => storedKmLabel(km, unit, false, 1)}
                duration={COUNT_SECONDS}
              />
            }
            caption={
              `${distanceUnitLabel(unit)} run` +
              (training.runs.longestKm !== null
                ? `, longest ${storedKmLabel(training.runs.longestKm, unit, true, 1)}`
                : "")
            }
          />
        )}
        {nutrition && (
          <StatRow
            compact={pictured}
            job="nutrition"
            value={`${nutrition.daysLogged} of ${firstDays?.count ?? 7}`}
            caption={`${plural(nutrition.daysLogged, "day", "days")} with food logged`}
          >
            {/* The average is over the food days, so a week whose
                days with food logged reached none has none. */}
            {nutrition.avgCalories !== null && (
              <p className="text-sm text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {nutrition.avgCalories.toLocaleString()}
                </span>{" "}
                {CALORIE_UNIT} a day on average
                {nutrition.target !== null && (
                  <>
                    , target{" "}
                    <span className="font-mono tabular-nums">
                      {nutrition.target.toLocaleString()}
                    </span>
                  </>
                )}
              </p>
            )}
            {nutrition.retuned && (
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                <Sparkles
                  className="size-3.5 text-foreground"
                  aria-hidden="true"
                />
                Your expenditure estimate updated this week.
              </p>
            )}
          </StatRow>
        )}
        {body && (
          <StatRow
            compact={pictured}
            numeral={!body.hidden}
            /* Hide-the-number: the direction in words, never a figure. */
            value={
              body.hidden || body.deltaKg === null
                ? body.direction === "stable"
                  ? "Steady"
                  : body.direction === "down"
                    ? "Down"
                    : "Up"
                : withSign(
                    body.deltaKg,
                    weightRateUnit === "lb"
                      ? formatWeightInUnit(Math.abs(body.deltaKg), "lbs")
                      : String(Math.abs(body.deltaKg))
                  )
            }
            caption={
              body.hidden || body.deltaKg === null
                ? "weight trend this week"
                : `${weightRateUnit}, weight trend this week`
            }
          >
            {body.projectionDate && (
              <p className="text-sm text-muted-foreground">
                On pace for your goal by{" "}
                <span className="font-mono tabular-nums">
                  {body.projectionDate}
                </span>
              </p>
            )}
            {/* Into the progress photos on Analytics' Body page. Plain
                navigation: carries no number, photo or body value. */}
            {onOpenPhotos && (
              <button
                type="button"
                onClick={onOpenPhotos}
                className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold link-standalone"
              >
                Progress photos
              </button>
            )}
          </StatRow>
        )}
      </div>
      {/* Docked to the slide's foot: with the week's picture above the
          counts the slide is taller than a 390 × 844 screen, and the way
          on (the verdict and its button) stays on the first screen while
          the counts scroll under it, as the finish screens keep Share and
          Done in reach. On a slide that fits it simply ends the column.
          It sticks past the slide's 20 px foot padding (`-bottom-5`), which
          sticky positioning keeps clear, so nothing shows beneath it. */}
      <div
        data-slide-foot
        className="sticky -bottom-5 z-10 -mx-4 -mb-5 mt-auto space-y-3 border-t border-border/35 bg-background/95 backdrop-blur-sm transparency-reduce:backdrop-blur-none transparency-reduce:bg-background px-4 pt-4 pb-5"
      >
        {/* The week's verdict, in words alone (App1 Q12): the 0–100
            score is shown on Progress alone, its number on the lead and
            its details under Score details. */}
        {headline && (
          <p className="text-sm text-foreground">{headline.verdict}</p>
        )}
        <Button variant="secondary" fullWidth onClick={next}>
          {nextLabel}
        </Button>
      </div>
    </div>
  );
}

const EFFORT_LABELS: Readonly<Record<number, string>> = {
  1000: "Fastest 1K",
  5000: "Fastest 5K",
  10000: "Fastest 10K",
};

/** The best's exercise or running pose, drawn. Decorative: the name is beside it. */
function BestArt({ best }: { best: WeekBest }) {
  if (best.kind === "run") {
    return (
      <img
        src={runPoseUrl(
          best.metric === "fastestEffort" ? "run-fast" : "run-easy"
        )}
        alt=""
        draggable={false}
        decoding="async"
        className="h-52 w-auto max-w-full object-contain"
      />
    );
  }
  const cutout = best.exerciseId ? getFormArtCutout(best.exerciseId) : null;
  if (cutout) {
    return (
      <img
        src={formArtCutoutUrl(cutout)}
        alt=""
        draggable={false}
        decoding="async"
        className="h-52 w-auto max-w-full object-contain exercise-drawing"
      />
    );
  }
  const figure = categoryFigureUri(
    getExerciseById(best.exerciseId ?? "")?.category ?? ""
  );
  if (figure) {
    return (
      <img src={figure} alt="" draggable={false} className="h-44 w-auto" />
    );
  }
  return (
    <Trophy className="size-16 text-achievement-strong" aria-hidden="true" />
  );
}

function BestMoment({
  best,
  count,
  next,
  nextLabel,
}: {
  best: WeekBest;
  /** The week's new bests, lifts and runs combined, this one included. */
  count: number;
  next: () => void;
  nextLabel: string;
}) {
  const more = Math.max(0, count - 1);
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  useEffect(() => {
    haptic("newBest");
  }, []);

  const isRun = best.kind === "run";
  const runTitle = isRun
    ? best.metric === "fastestEffort"
      ? (EFFORT_LABELS[best.meters] ??
        `Fastest ${distanceLabel(best.meters, distanceUnit)}`)
      : "Longest run"
    : "";

  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-sm font-semibold text-achievement-strong">
        Best moment
      </h2>
      <div className="mt-4 flex min-h-44 items-center justify-center">
        <BestArt best={best} />
      </div>
      <div className="mt-4 space-y-2 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-achievement/15 px-3 py-1 text-sm font-semibold text-achievement-strong">
          <Trophy className="size-4" aria-hidden="true" />
          New best
        </span>
        {isRun ? (
          <>
            <p className="text-h2 font-extrabold text-foreground text-balance">
              {runTitle}
            </p>
            <p className="text-foreground">
              {best.metric === "fastestEffort" && best.seconds != null ? (
                <span className="text-display font-extrabold font-figure tabular-nums">
                  {finishTimeLabel(best.seconds)}
                </span>
              ) : (
                <>
                  <span className="text-display font-extrabold font-figure tabular-nums">
                    {distanceValue(best.meters, distanceUnit)}
                  </span>
                  <span className="text-xl font-semibold text-muted-foreground">
                    {" "}
                    {distanceUnitLabel(distanceUnit)}
                  </span>
                </>
              )}
            </p>
            {best.previous && (
              <p className="text-sm text-muted-foreground">
                Previous best{" "}
                <span className="font-mono tabular-nums">
                  {best.metric === "fastestEffort" &&
                  best.previous.seconds != null
                    ? finishTimeLabel(best.previous.seconds)
                    : distanceLabel(best.previous.meters, distanceUnit)}
                </span>
                , {formatDayMonth(parseLocalDate(best.previous.date))}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-h2 font-extrabold text-foreground text-balance">
              {best.exerciseName}
            </p>
            <p className="text-foreground">
              <span className="text-display font-extrabold font-figure tabular-nums">
                {loadIn(best.weight, liftUnit)}
              </span>
              <span className="text-xl font-semibold text-muted-foreground">
                {" "}
                {liftUnitLabel(liftUnit)} ×{" "}
              </span>
              <span className="text-display font-extrabold font-figure tabular-nums">
                {best.reps}
              </span>
            </p>
            {best.previous && (
              <p className="text-sm text-muted-foreground">
                Previous best{" "}
                <span className="font-mono tabular-nums">
                  {formatLoad(best.previous.weight, liftUnit)} ×{" "}
                  {best.previous.reps}
                </span>
                , {formatDayMonth(parseLocalDate(best.previous.date))}
              </p>
            )}
          </>
        )}
        {more > 0 && (
          <p className="text-sm text-muted-foreground">
            And <span className="font-mono tabular-nums">{more}</span> more{" "}
            {plural(more, "new best", "new bests")} this week
          </p>
        )}
      </div>
      <div className="mt-auto pt-8">
        <Button fullWidth onClick={next}>
          {nextLabel}
        </Button>
      </div>
    </div>
  );
}

/**
 * Weekly Review (Rev1) — the Monday recap, told as cards (DS3): the week
 * in numbers, its best moment when a new best was set, on a month's first
 * Monday what Pro did in the month before (App1 Q56, `ProMonthCard`), and
 * the week ahead, where next week is agreed (App1 Q36, `WeekAheadEnding`).
 * All content rules live in weeklyReviewViewModel and proReport; this page
 * is layout only.
 */
export default function WeeklyReview() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const weekly = useWeeklyReview();
  const { review, weekKey, failed, retry } = weekly;
  /* Read with the week, so the cards are whole when they first show: a
     card arriving later would move the one the person is reading. */
  const proMonth = useProMonthReport(weekKey);
  const loading = weekly.loading || proMonth.loading;
  const [shareOpen, setShareOpen] = useState(false);

  // D16 — the personal "why", resurfaced. Empty/whitespace = no why set.
  const trainingWhy = profile?.trainingWhy?.trim() || undefined;

  // Defer marking the review viewed until the user reaches the final slide
  // (or on a single-slide review like "Your first review"), so backing out
  // accidentally from slide 1 doesn't permanently hide the Home entry.
  const { dismiss } = useDismissOnce(reviewViewedKey(weekKey));
  const viewedRef = useRef(false);
  const [activeSlide, setActiveSlide] = useState(0);

  /* Back to wherever the recap was opened from; opened directly (a
     notification, a bookmark), there is nowhere to go back to, so Home. */
  const close = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/", { replace: true });
  };

  const eyebrow = review
    ? review.firstDays
      ? `Since you joined · ${formatWeekRange(review.firstDays.start, review.range.end)}`
      : `Last week · ${formatWeekRange(review.range.start, review.range.end)}`
    : "Last week";

  let slides: RecapSlide[];
  if (loading) {
    slides = [
      {
        key: "loading",
        label: "Loading",
        render: () => (
          <div className="flex flex-1 items-center justify-center">
            <Spinner />
          </div>
        ),
      },
    ];
  } else if (failed) {
    slides = [
      {
        key: "failed",
        label: "Couldn’t load",
        render: () => (
          <div className="flex flex-1 flex-col" role="alert">
            <h2 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground">
              Couldn&rsquo;t load your review
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Check your connection and try again.
            </p>
            <div className="mt-auto space-y-2 pt-8">
              <Button variant="neutral" fullWidth onClick={retry}>
                Try again
              </Button>
              <Button fullWidth variant="ghost" onClick={close}>
                Done
              </Button>
            </div>
          </div>
        ),
      },
    ];
  } else if (!review) {
    slides = [
      {
        key: "none",
        label: "Your first review",
        render: () => (
          <div className="flex flex-1 flex-col">
            <h2 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground">
              Your first review
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Your first review appears after your first week with a logged
              workout, run, meal or weigh-in.
            </p>
            {/* Until then the page shows the plan for the week under way,
                not a sentence on an empty page. */}
            <div className="mt-8 space-y-3">
              <SectionHeading size="compact">The week ahead</SectionHeading>
              <WeekAheadEnding
                preview
                reviewedWeekKey={weekKey}
                trainingWhy={trainingWhy}
                uid={user?.uid ?? null}
                onClose={close}
              />
            </div>
            <div className="mt-auto pt-8">
              <Button variant="neutral" fullWidth onClick={close}>
                Done
              </Button>
            </div>
          </div>
        ),
      },
    ];
  } else {
    const best =
      review.kind === "normal" ? (review.training?.best ?? null) : null;
    // Never show a paying user a slide saying Pro made zero changes.
    const pro =
      proMonth.report && proMonth.report.lines.length > 0
        ? proMonth.report
        : null;
    const proSlides: RecapSlide[] = pro
      ? [
          {
            key: "pro",
            label: `Pro in ${pro.month.name}`,
            render: (next) => (
              <ProMonthCard
                monthName={pro.month.name}
                lines={pro.lines}
                next={next}
              />
            ),
          },
        ]
      : [];
    /* What the card before the week ahead's button names. */
    const toAhead = pro ? `Pro in ${pro.month.name}` : "The week ahead";
    const ahead: RecapSlide = {
      key: "ahead",
      label: "The week ahead",
      render: () => (
        <WeekAheadEnding
          reviewedWeekKey={weekKey}
          trainingWhy={trainingWhy}
          uid={user?.uid ?? null}
          onClose={close}
        />
      ),
    };
    if (review.kind === "quiet") {
      slides = [
        {
          key: "quiet",
          label: "A quiet week",
          render: (next) => (
            <div className="flex flex-1 flex-col">
              <h2 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground">
                A quiet week
              </h2>
              <p className="mt-3 text-base text-muted-foreground">
                Nothing logged last week. The week ahead is a fresh start.
              </p>
              <div className="mt-auto pt-8">
                <Button variant="secondary" fullWidth onClick={next}>
                  {toAhead}
                </Button>
              </div>
            </div>
          ),
        },
        ...proSlides,
        ahead,
      ];
    } else {
      slides = [
        {
          key: "week",
          label: "Your week",
          render: (next) => (
            <YourWeek
              review={review}
              next={next}
              nextLabel={best ? "Your best moment" : toAhead}
              onOpenPhotos={user ? () => navigate("/history?view=body") : null}
              onShare={
                review.training &&
                (review.training.lifts || review.training.runs)
                  ? () => {
                      haptic("light");
                      setShareOpen(true);
                    }
                  : null
              }
            />
          ),
        },
        ...(best
          ? [
              {
                key: "best",
                label: "Best moment",
                render: (next: () => void) => (
                  <BestMoment
                    best={best}
                    count={review.training?.prsHit ?? 1}
                    next={next}
                    nextLabel={toAhead}
                  />
                ),
              },
            ]
          : []),
        ...proSlides,
        ahead,
      ];
    }
  }

  const reachedEnd = !loading && !failed && activeSlide >= slides.length - 1;
  useEffect(() => {
    if (!reachedEnd || viewedRef.current) return;
    viewedRef.current = true;
    dismiss();
    // Monday's notification for this week has nothing left to say.
    if (review) void retireReviewReminder(weekKey).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once: `dismiss` takes a new identity per render and must not re-fire
  }, [reachedEnd]);

  const training = review?.kind === "normal" ? review.training : null;
  return (
    <>
      <RecapStory
        eyebrow={eyebrow}
        slides={slides}
        onClose={close}
        onSlideChange={setActiveSlide}
      />
      {review && training && shareOpen && (
        <ShareCardSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          data={{
            template: "recap",
            handle: profile?.displayName || "Athlete",
            date: formatWeekRange(review.range.start, review.range.end),
            sessionsCount:
              (training.lifts?.done ?? 0) + (training.runs?.count ?? 0),
            distanceKm: training.runs?.km ?? 0,
            totalVolumeKg: training.lifts?.tonnageKg ?? 0,
          }}
        />
      )}
    </>
  );
}
