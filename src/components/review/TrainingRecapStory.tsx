import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Share, Trophy } from "lucide-react";
import RecapOverlay from "@/components/review/RecapOverlay";
import RecapStory, { type RecapSlide } from "@/components/review/RecapStory";
import StatRow from "@/components/review/StatRow";
import RecapCalendar, { RecapMonths } from "@/components/review/RecapCalendar";
import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import { loadShareCardSheet } from "@/components/share/loadShareCardSheet";
import { useLoadAhead } from "@/hooks/useLoadAhead";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { useAuth } from "@/lib/auth";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useTrainingRecap } from "@/hooks/useTrainingRecap";
import {
  RECAP_MIN_SESSIONS,
  recapPhoto,
  sessionsBesideLine,
  type RecapBest,
  type RecapPeriod,
  type TrainingRecap,
} from "@/lib/trainingRecap";
import type { WeekBest } from "@/lib/weeklyReviewViewModel";
import { parseLocalDate } from "@/lib/dateHelpers";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { haptic } from "@/lib/haptic";
import {
  formatLoad,
  liftUnitLabel,
  loadIn,
  type LiftUnit,
} from "@/lib/liftLoad";
import { distanceLabel, finishTimeLabel, storedKmLabel } from "@/lib/runLabels";
import { runPoseUrl } from "@/lib/runPoses";
import { formatDayMonth, formatMonthYear } from "@/utils/formatters";
import "@/styles/archivo-cover.css";

const SHEETS_AHEAD = [loadShareCardSheet];

/** The recap's counts land as the weekly review's do. */
const COUNT_SECONDS = 0.6;

/** The bests the last page lists: a phone's height of them. */
const MAX_BESTS = 5;

const EFFORTS: Readonly<Record<number, string>> = {
  1000: "Fastest 1K",
  5000: "Fastest 5K",
  10000: "Fastest 10K",
};

/** A best in words: its name, its figure and the one it beat. */
function bestWords(
  best: WeekBest,
  liftUnit: LiftUnit,
  distanceUnit: DistanceUnit
): { name: string; figure: string; before: string | null } {
  if (best.kind === "run") {
    const say = (at: { meters: number; seconds?: number }) =>
      best.metric === "fastestEffort" && at.seconds != null
        ? finishTimeLabel(at.seconds)
        : distanceLabel(at.meters, distanceUnit);
    return {
      name:
        best.metric === "fastestEffort"
          ? (EFFORTS[best.meters] ??
            `Fastest ${distanceLabel(best.meters, distanceUnit)}`)
          : "Longest run",
      figure: say(best),
      before: best.previous ? say(best.previous) : null,
    };
  }
  const say = (at: { weight: number; reps: number }) =>
    at.weight > 0
      ? `${formatLoad(at.weight, liftUnit)} × ${at.reps}`
      : `${at.reps} reps`;
  return {
    name: best.exerciseName,
    figure: say(best),
    before: best.previous ? say(best.previous) : null,
  };
}

/** The best's lift or run, drawn. Decorative: the name is beside it. */
function BestArt({ best }: { best: WeekBest }) {
  const lift = best.kind === "run" ? null : best;
  const cutout = lift?.exerciseId ? getFormArtCutout(lift.exerciseId) : null;
  const src =
    best.kind === "run"
      ? runPoseUrl(best.metric === "fastestEffort" ? "run-fast" : "run-easy")
      : cutout
        ? formArtCutoutUrl(cutout)
        : null;
  if (!src)
    return (
      <Trophy className="size-24 text-achievement-strong" aria-hidden="true" />
    );
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      className="exercise-drawing h-[240px] w-auto max-w-full object-contain"
    />
  );
}

/** Page one: the photograph with the month's name, its days, its totals. */
function Opening({
  period,
  recap,
  foot,
}: {
  period: RecapPeriod;
  recap: TrainingRecap;
  foot: ReactNode;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const beside = sessionsBesideLine(recap, period);
  const sessions = `${recap.sessions} ${recap.sessions === 1 ? "session" : "sessions"}`;
  return (
    <div className="flex flex-1 flex-col">
      <div className="relative flex min-h-[clamp(200px,34svh,330px)] flex-col justify-end overflow-hidden rounded-3xl bg-black p-5">
        <img
          src={recapPhoto(recap, period)}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover object-[50%_25%]"
        />
        <div className="photo-hero-scrim" aria-hidden="true" />
        <div className="relative @container">
          <h2
            className="photo-hero__title text-white"
            style={
              {
                "--title-size": "3.5rem",
                "--title-cap": "72px",
                /* "September" fills the photograph's width, no more. */
                "--title-fit": `${(118 / period.name.length).toFixed(1)}cqi`,
              } as CSSProperties
            }
          >
            {period.name}
          </h2>
          <p className="mt-2 text-base font-semibold text-white">
            {beside ? `${sessions}, ${beside}` : sessions}
          </p>
        </div>
      </div>
      <div className="mt-5">
        {period.kind === "year" ? (
          <RecapMonths year={period.name} months={recap.months} />
        ) : (
          <RecapCalendar start={period.start} days={recap.days} />
        )}
      </div>
      {recap.sessions > 0 && (
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-4 border-t border-border/60 pt-5">
          {recap.tonnageKg > 0 && (
            <StatRow
              compact
              job="lifting"
              value={
                <AnimatedNumber
                  value={Math.round(loadIn(recap.tonnageKg, liftUnit))}
                  duration={COUNT_SECONDS}
                />
              }
              caption={`${liftUnitLabel(liftUnit)} lifted`}
            />
          )}
          {recap.metres > 0 && (
            <StatRow
              compact
              job="running"
              value={
                <AnimatedNumber
                  value={Math.round(recap.metres / 100) / 10}
                  format={(km) => storedKmLabel(km, distanceUnit, false, 1)}
                  duration={COUNT_SECONDS}
                />
              }
              caption={`${distanceUnitLabel(distanceUnit)} run`}
            />
          )}
          {recap.bestCount > 0 && (
            <StatRow
              compact
              job="achievement"
              value={
                <AnimatedNumber
                  value={recap.bestCount}
                  duration={COUNT_SECONDS}
                />
              }
              caption={recap.bestCount === 1 ? "new best" : "new bests"}
            />
          )}
        </div>
      )}
      <div className="mt-auto space-y-2 pt-6">{foot}</div>
    </div>
  );
}

/** Page two: the period's biggest step up, drawn. */
function BestMoment({ best, foot }: { best: WeekBest; foot: ReactNode }) {
  const words = bestWords(best, useLiftUnit(), useDistanceUnit());
  useEffect(() => {
    haptic("newBest");
  }, []);
  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-2xl font-bold text-foreground">Your best moment</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {formatDayMonth(parseLocalDate(best.date))}
      </p>
      <div className="flex min-h-[240px] flex-1 items-center justify-center py-4">
        <BestArt best={best} />
      </div>
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{words.name}</p>
        <p className="font-figure text-5xl font-bold text-achievement-strong">
          {words.figure}
        </p>
        {words.before && best.previous && (
          <p className="pt-1 text-sm text-muted-foreground">
            It was {words.before} on{" "}
            {formatDayMonth(parseLocalDate(best.previous.date))}
          </p>
        )}
      </div>
      <div className="mt-6 space-y-2">{foot}</div>
    </div>
  );
}

/** Page three: every lift that went up, each beside what it was, to scale. */
function Bests({
  bests,
  foot,
}: {
  bests: readonly RecapBest[];
  foot: ReactNode;
}) {
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-2xl font-bold text-foreground">New bests</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The biggest step up in each, against what it was.
      </p>
      <ul className="mt-5 rounded-2xl bg-card px-4 surface-flat">
        {bests.slice(0, MAX_BESTS).map(({ key, best, was }) => {
          const words = bestWords(best, liftUnit, distanceUnit);
          const Icon = best.kind === "run" ? RunIcon : LiftIcon;
          return (
            <li key={key} className="row-divider py-4 [--row-end:0px]">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                  <Icon
                    className={
                      best.kind === "run"
                        ? "size-4 shrink-0 text-running-strong"
                        : "size-4 shrink-0 text-lifting"
                    }
                    aria-hidden="true"
                  />
                  {words.name}
                </span>
                <span className="text-base font-bold text-achievement-strong">
                  {words.figure}
                </span>
              </p>
              {was !== null && words.before && (
                <>
                  <span aria-hidden="true" className="mt-2.5 flex h-2 gap-0.5">
                    <span
                      className="rounded-l-full bg-muted-foreground/40"
                      style={{ width: `${(was * 100).toFixed(1)}%` }}
                    />
                    <span className="min-w-1.5 flex-1 rounded-r-full bg-achievement" />
                  </span>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Was {words.before}
                  </p>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-auto space-y-2 pt-6">{foot}</div>
    </div>
  );
}

/** The recap's pages, from its figures. */
export function TrainingRecapPages({
  period,
  recap,
  onClose,
}: {
  period: RecapPeriod;
  recap: TrainingRecap;
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [shareOpen, setShareOpen] = useState(false);
  useLoadAhead(SHEETS_AHEAD);
  const thin = recap.sessions < RECAP_MIN_SESSIONS;
  const best = recap.bests[0]?.best ?? null;

  const share = (
    <Button
      variant={thin ? "secondary" : "primary"}
      fullWidth
      leftIcon={<Share className="size-4" aria-hidden="true" />}
      onClick={() => {
        haptic("light");
        setShareOpen(true);
      }}
    >
      {`Share your ${period.name}`}
    </Button>
  );
  const done = (
    <Button variant="ghost" fullWidth onClick={onClose}>
      Done
    </Button>
  );
  const onward = (label: string, next: () => void) => (
    <Button
      fullWidth
      onClick={() => {
        haptic("light");
        next();
      }}
    >
      {label}
    </Button>
  );

  const slides: RecapSlide[] = [
    {
      key: "days",
      label: period.name,
      render: (next) => (
        <Opening
          period={period}
          recap={recap}
          foot={
            thin ? (
              /* Too little to look back on, so it looks forward. */
              <>
                {onward("See your next session", () => {
                  onClose();
                  navigate("/program");
                })}
                {done}
              </>
            ) : best ? (
              onward("Your best moment", next)
            ) : (
              <>
                {share}
                {done}
              </>
            )
          }
        />
      ),
    },
  ];
  if (!thin && best) {
    const more = recap.bests.length > 1;
    slides.push({
      key: "best",
      label: "Your best moment",
      render: (next) => (
        <BestMoment
          best={best}
          foot={
            more ? (
              onward("All your new bests", next)
            ) : (
              <>
                {share}
                {done}
              </>
            )
          }
        />
      ),
    });
    if (more)
      slides.push({
        key: "bests",
        label: "New bests",
        render: () => (
          <Bests
            bests={recap.bests}
            foot={
              <>
                {share}
                {done}
              </>
            }
          />
        ),
      });
  }

  const when =
    period.kind === "year"
      ? period.name
      : formatMonthYear(parseLocalDate(period.start));
  return (
    <RecapOverlay name={`Your ${period.name}`}>
      <RecapStory
        eyebrow={period.kind === "year" ? "Your year" : when}
        slides={slides}
        onClose={onClose}
        title={`Your ${period.name}`}
        label={`Your ${period.name}`}
      />
      {shareOpen && (
        <ShareCardSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          data={{
            template: "recap",
            recapTitle: `My ${period.name}`,
            handle: profile?.displayName || "Athlete",
            date: when,
            sessionsCount: recap.sessions,
            distanceKm: Math.round(recap.metres / 100) / 10,
            totalVolumeKg: recap.tonnageKg,
          }}
        />
      )}
    </RecapOverlay>
  );
}

/**
 * "Your December", and in January "Your 2026", for everyone: the
 * sessions over a photograph with the days they fell on, the best moment
 * with its drawing, then every new best beside what it was. Full screen,
 * as the weekly review is, and opened from its row on Home, since a reward
 * never opens over Home by itself (ADR-0004).
 *
 * `onShown` fires once it has drawn, so a read that failed leaves the row.
 */
export default function TrainingRecapStory({
  period,
  onShown,
  onClose,
}: {
  period: RecapPeriod;
  onShown?: () => void;
  onClose: () => void;
}) {
  const { loading, recap, retry } = useTrainingRecap(period);
  const drawn = recap !== null;
  useEffect(() => {
    if (drawn) onShown?.();
    // Once, when it first draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn]);

  if (recap)
    return (
      <TrainingRecapPages period={period} recap={recap} onClose={onClose} />
    );
  return (
    <RecapOverlay name={`Your ${period.name}`}>
      <RecapStory
        eyebrow={`Your ${period.name}`}
        onClose={onClose}
        title={`Your ${period.name}`}
        label={`Your ${period.name}`}
        slides={[
          loading
            ? {
                key: "loading",
                label: "Loading",
                render: () => (
                  <div className="flex flex-1 items-center justify-center">
                    <Spinner />
                  </div>
                ),
              }
            : {
                key: "failed",
                label: "Couldn’t load",
                render: () => (
                  <div className="flex flex-1 flex-col" role="alert">
                    <h2 className="text-2xl font-bold text-foreground">
                      Couldn&rsquo;t load your {period.name}
                    </h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Check your connection and try again.
                    </p>
                    <div className="mt-auto space-y-2 pt-8">
                      <Button variant="neutral" fullWidth onClick={retry}>
                        Try again
                      </Button>
                      <Button variant="ghost" fullWidth onClick={onClose}>
                        Done
                      </Button>
                    </div>
                  </div>
                ),
              },
        ]}
      />
    </RecapOverlay>
  );
}
