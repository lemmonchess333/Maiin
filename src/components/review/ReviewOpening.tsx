import Button from "@/components/ui/Button";
import WeekCovers from "@/components/review/WeekCovers";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { HeroTitle, PhotoHeroFrame } from "@/components/home/SessionHero";
import { JOB_TEXT, type StatJob } from "@/components/review/statJob";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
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

/** Three tiles across; two for four sessions, so none sits on a row of its
 *  own, and one or two share the row. Fewer where the text is large. */
function tileColumns(sessions: number): string {
  if (sessions === 1) return "grid-cols-1";
  return sessions === 2 || sessions === 4
    ? "grid-cols-[repeat(auto-fill,minmax(max(5.5em,45%),1fr))]"
    : "grid-cols-[repeat(auto-fill,minmax(max(5.5em,30%),1fr))]";
}

/** One session of the week: who it was, when, and the way to its page. */
function SessionTile({
  session,
  onPreviewSession,
}: {
  session: ReviewSession;
  onPreviewSession?: (session: ReviewSession) => void;
}) {
  const lift = session.sport === "lift";
  const day = parseLocalDate(session.day);
  const className = cn(
    "flex min-w-0 flex-1 flex-col items-center rounded-xl bg-card px-1.5 pt-2 pb-2.5 text-center surface-flat",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
    PRESS_CARD
  );
  const content = (
    <>
      <span
        aria-hidden="true"
        className="flex h-[76px] w-full items-end justify-center"
      >
        {session.art && (
          <img
            src={session.art}
            alt=""
            draggable={false}
            decoding="async"
            className="exercise-drawing max-h-[74px] w-auto max-w-full object-contain"
          />
        )}
      </span>
      <span
        className={cn(
          "mt-1.5 text-xs font-semibold",
          lift ? "text-lifting-strong" : "text-running-strong"
        )}
      >
        {formatShortWeekday(day)}
      </span>{" "}
      <span className="line-clamp-2 w-full text-sm font-semibold leading-tight text-foreground text-balance [overflow-wrap:anywhere]">
        {/* "Easy run · Treadmill" broke with the dot at the start of a line. */}
        {session.title.split(" · ").map((part) => (
          <span key={part} className="block">
            <InlineNumerals>{part}</InlineNumerals>
          </span>
        ))}
      </span>
    </>
  );
  return (
    <li className="flex">
      {onPreviewSession ? (
        <Button
          variant="ghost"
          className={cn("gap-0 font-normal", className)}
          onClick={() => onPreviewSession(session)}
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
        </Link>
      )}
    </li>
  );
}

/**
 * The weekly review's first page for a week with training in it (owner, 26
 * December 2026): the week's name and photographs, what was done, its three
 * figures, and a tile a session, each the way to that session. What else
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
        {lifts && (
          <Figure
            job="lifting"
            value={
              <AnimatedNumber
                value={liftVolumeIn(lifts.tonnageKg, liftUnit)}
                duration={COUNT_SECONDS}
              />
            }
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
          className={cn("mt-4 grid gap-2", tileColumns(sessions.length))}
        >
          {sessions.map((session) => (
            <SessionTile
              key={session.key}
              session={session}
              onPreviewSession={onPreviewSession}
            />
          ))}
        </ul>
      )}
    </>
  );
}
