import WeekCovers from "@/components/review/WeekCovers";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { HeroTitle, PhotoHeroFrame } from "@/components/home/SessionHero";
import { JOB_TEXT, type StatJob } from "@/components/review/statJob";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import Button from "@/components/ui/Button";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { parseLocalDate } from "@/lib/dateHelpers";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { haptic } from "@/lib/haptic";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import type { ReviewSession } from "@/lib/reviewWeek";
import { storedKmLabel } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import type { WeeklyReview } from "@/lib/weeklyReviewViewModel";
import { formatShortWeekday } from "@/utils/formatters";
import "@/styles/archivo-cover.css";

type Training = NonNullable<WeeklyReview["training"]>;

/** How long the counts take: the Food ring's, so they land before the eye
 *  moves on. */
const COUNT_SECONDS = 0.6;

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "2 lifts and 1 run", and "in your first 3 days" of the week someone
 *  joined in. */
function doneLine(
  { lifts, runs }: Training,
  firstDays: WeeklyReview["firstDays"]
): string {
  const done = [
    lifts && counted(lifts.done, "lift"),
    runs && counted(runs.count, "run"),
  ]
    .filter(Boolean)
    .join(" and ");
  if (!firstDays) return done;
  return firstDays.count === 1
    ? `${done} on your first day`
    : `${done} in your first ${firstDays.count} days`;
}

/** Against the week before, on a week up or level only: a week down says
 *  nothing (§14n rule 47, Streak1). */
function beforeLine(more: number | null): string | null {
  if (more === null) return null;
  return more === 0
    ? "As many as the week before"
    : `${more} more than the week before`;
}

function Figure({
  value,
  label,
  job,
}: {
  value: ReactNode;
  label: string;
  job?: StatJob;
}) {
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end">
      <dt className="text-sm text-muted-foreground">
        <InlineNumerals>{label}</InlineNumerals>
      </dt>
      <dd
        data-stat-job={job}
        className={cn(
          "text-2xl font-extrabold font-figure tabular-nums",
          job ? JOB_TEXT[job] : "text-foreground"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** A saved session is one readable row, with its actual training result: the
 *  weight a lift moved or how far a run went. A bodyweight or timed session
 *  and a circuit have no weight to add up, so they show none, never "0 kg". */
function SessionRow({
  session,
  onPreview,
}: {
  session: ReviewSession;
  /** Stands in for the way to the session's page, for sample sessions that
   *  have none. */
  onPreview?: (session: ReviewSession) => void;
}) {
  const lift = session.sport === "lift";
  const day = parseLocalDate(session.day);
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const volume = Math.round(liftVolumeIn(session.total, liftUnit));
  const metric =
    session.total <= 0 || (lift && volume === 0)
      ? null
      : lift
        ? `${volume.toLocaleString()} ${liftUnitLabel(liftUnit)}`
        : storedKmLabel(session.total / 1000, unit, true, 1);
  const className = cn(
    "flex min-h-[44px] items-center gap-[8px] px-[12px] py-2",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
    PRESS_CARD
  );
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "size-[8px] shrink-0",
          lift
            ? "rotate-45 bg-lifting-strong"
            : "rounded-full bg-running-strong"
        )}
      />
      {/* On a phone's width at large text (the rem grows with it) the name
          takes a line of its own, and the px margins leave it the room, so
          "Conditioning" is not broken inside the word. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[8px]">
        <span className="text-xs text-muted-foreground">
          {formatShortWeekday(day)}
        </span>{" "}
        <span className="min-w-0 flex-[1_1_4.5em] break-words @max-[15rem]:basis-full text-sm font-semibold leading-tight text-foreground">
          <InlineNumerals>{session.title}</InlineNumerals>
        </span>{" "}
        {metric && (
          <span className="whitespace-nowrap text-xs font-semibold text-foreground">
            <InlineNumerals>{metric}</InlineNumerals>
          </span>
        )}
      </span>
    </>
  );
  return (
    <li className="@container">
      {onPreview ? (
        <Button
          variant="ghost"
          onClick={() => onPreview(session)}
          className={cn(
            className,
            "w-full justify-start rounded-none text-left font-normal"
          )}
        >
          {content}
        </Button>
      ) : (
        <Link
          to={session.to}
          onClick={() => haptic("light")}
          className={className}
        >
          {content}
          <ChevronRight
            size={14}
            className="shrink-0 text-muted-foreground"
            aria-hidden
          />
        </Link>
      )}
    </li>
  );
}

/**
 * The weekly review's first page for a week with training in it (owner, 26
 * December 2026): the week's name and photographs, what was done, its three
 * figures, and a row a session, each the way to that session. What else
 * the week held is ruled rows under them.
 */
export default function ReviewOpening({
  title,
  photo,
  training,
  firstDays,
  sessions,
  onPreviewSession,
}: {
  title: string;
  photo: string;
  training: Training;
  firstDays: WeeklyReview["firstDays"];
  sessions: readonly ReviewSession[];
  onPreviewSession?: (session: ReviewSession) => void;
}) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const { lifts, runs, ofPlanned } = training;
  const total = (lifts?.done ?? 0) + (runs?.count ?? 0);
  /** Null in a week whose lifts moved no weight, which is not "0 kg". */
  const lifted = lifts && Math.round(liftVolumeIn(lifts.tonnageKg, liftUnit));
  const before = beforeLine(training.moreThanWeekBefore);
  const summary = (
    <>
      <p className="mt-2 text-base font-semibold text-foreground">
        <InlineNumerals>{doneLine(training, firstDays)}</InlineNumerals>
      </p>
      {before && (
        <p className="text-sm text-muted-foreground" data-week-before>
          <InlineNumerals>{before}</InlineNumerals>
        </p>
      )}
    </>
  );
  return (
    <>
      {sessions.length ? (
        <div className="@container text-center">
          <HeroTitle title={title} oneLine />
          <WeekCovers covers={sessions.slice(0, 3)} />
          {summary}
        </div>
      ) : (
        <PhotoHeroFrame story photo={photo}>
          <HeroTitle title={title} oneLine />
          {summary}
        </PhotoHeroFrame>
      )}
      {/* The counts count up as the review opens (DS3), the moment they are
          the news; plain text under Reduce Motion, from the first paint. */}
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(5em,1fr))] gap-x-3 gap-y-2 border-t border-transparent pt-4 text-center dark:border-border">
        <Figure
          value={<AnimatedNumber value={total} duration={COUNT_SECONDS} />}
          label={
            ofPlanned !== null
              ? `of ${counted(ofPlanned, "session")}`
              : total === 1
                ? "session"
                : "sessions"
          }
        />
        {!!lifted && (
          <Figure
            job="lifting"
            value={<AnimatedNumber value={lifted} duration={COUNT_SECONDS} />}
            label={`${liftUnitLabel(liftUnit)} lifted`}
          />
        )}
        {runs && (
          <Figure
            job="running"
            /* Stored KILOMETRES, shown in the reader's unit at every step
               of the count. */
            value={
              <AnimatedNumber
                value={runs.km}
                format={(km) => storedKmLabel(km, unit, false, 1)}
                duration={COUNT_SECONDS}
              />
            }
            label={`${distanceUnitLabel(unit)} run`}
          />
        )}
      </dl>
      {sessions.length > 0 && (
        <ul
          aria-label="Your sessions"
          className="mt-4 overflow-hidden rounded-xl bg-card divide-y divide-border/40 surface-flat"
        >
          {sessions.map((session) => (
            <SessionRow
              key={session.key}
              session={session}
              onPreview={onPreviewSession}
            />
          ))}
        </ul>
      )}
    </>
  );
}
