import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight } from "lucide-react";
import { DayOneWeek } from "@/components/analytics/ProgressDayOne";
import {
  StoryBody,
  StoryBodyWaiting,
  StoryDistances,
  StoryTimes,
  StoryWeeks,
} from "@/components/analytics/StoryPictures";
import StoryLayout from "./StoryLayout";
import {
  LineBar,
  ProgressStorySkeleton,
  Skeleton,
} from "@/components/LoadingSkeleton";
import SectionHeading from "@/components/ui/SectionHeading";
import type { FirstWeekRead } from "@/hooks/useFirstWeek";
import { haptic } from "@/lib/haptic";
import type { ProgressStory as Story } from "@/lib/progressStory";
import {
  NO_STORY_HEADLINE,
  storyWords,
  runHighlight,
  showsLiftCount,
  type StoryRow,
  type StoryUnits,
} from "@/lib/progressStoryWords";
import { cn } from "@/lib/utils";

/** What the lit body shows, for a reader who cannot see it. */
const BODY_LABEL: Partial<Record<Story["kind"], string>> = {
  stronger: "Muscles used by the lifts that improved",
  both: "Muscles used by the lifts that improved",
  liftUp: "Muscles used by the lifts that improved",
  started: "The muscles you have trained so far",
  away: "The muscles you trained last time",
};

const HEADLINE = "text-h2 font-bold text-pretty break-words text-foreground";

function TrainingFigures({
  story,
  units,
}: {
  story: Story;
  units: StoryUnits;
}) {
  const run = story.run && runHighlight(story.run, units);
  return (
    <div className="space-y-4">
      <SectionHeading id="progress-story">
        {story.sinceFirst ? "Highlights" : "Last 4 weeks"}
      </SectionHeading>
      <p>
        <span className="block font-figure text-h1 font-bold tabular-nums">
          {story.liftsUp}{" "}
          <span className="font-sans text-h3 font-semibold text-muted-foreground">
            of
          </span>{" "}
          {story.liftsCompared}
        </span>{" "}
        <span className="block text-sm text-muted-foreground">
          {story.sinceFirst
            ? "Lifts improved since starting"
            : "Lifts improved"}
        </span>
      </p>
      {run && (
        <p>
          <span className="block font-figure text-h1 font-bold tabular-nums">
            {run.value}
            {run.unit && (
              <span className="font-sans text-h3 font-semibold text-muted-foreground">
                {" "}
                {run.unit}
              </span>
            )}
          </span>{" "}
          <span className="block text-sm text-muted-foreground">
            {run.label}
          </span>
        </p>
      )}
    </div>
  );
}

/** One comparison: the lift or run, what it was, what it is now. The whole
 *  row opens it. At larger text the figures drop under the name. */
function Row({ row }: { row: StoryRow }) {
  return (
    <li className="row-divider [--row-end:0px]">
      <Link
        to={row.href}
        onClick={() => haptic("light")}
        className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-min flex-1">
            <span className="block text-base font-semibold text-foreground break-words">
              {row.name}
            </span>
            <span className="block text-sm text-muted-foreground text-pretty">
              {row.detail}
            </span>
          </span>
          <span className="ml-auto flex flex-wrap items-center justify-end gap-x-1.5 font-figure tabular-nums">
            {row.from && (
              <>
                <span className="text-base text-muted-foreground">
                  {row.from}
                </span>
                <span className="sr-only"> to </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-[14px] shrink-0 text-muted-foreground"
                />
              </>
            )}
            <span className="whitespace-nowrap text-h3 font-bold text-foreground">
              {row.to}
              {row.unit && (
                <span className="font-sans text-sm font-medium text-muted-foreground">
                  {" "}
                  {row.unit}
                </span>
              )}
            </span>
          </span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-[16px] shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  );
}

/** The numbers behind the headline, each a tap from where it came from:
 *  two things the person did, side by side. */
export function StoryRows({
  story,
  units,
}: {
  story: Story;
  units: StoryUnits;
}) {
  const words = useMemo(() => storyWords(story, units), [story, units]);
  if (words.rows.length === 0) return null;
  return (
    <section aria-label={words.rowsTitle} className="space-y-1 pt-4">
      <SectionHeading>{words.rowsTitle}</SectionHeading>
      <ul>
        {words.rows.map((row) => (
          <Row key={row.key} row={row} />
        ))}
      </ul>
    </section>
  );
}

/** Wait for both sports before showing a comparison. A muscle map and
 * its reading share a row. Charts need the full width below their title. */
export default function ProgressStory({
  story,
  waiting = false,
  waitsAsBody = true,
  arrived = false,
  units,
  week,
  sessionsLink,
}: {
  /** Null when the lists hold nothing it can truly claim: one of them
   *  didn't load, and the other has no news. */
  story: Story | null;
  /** The lifts or the runs are still being read. */
  waiting?: boolean;
  /** The last story on this phone was told with the body. */
  waitsAsBody?: boolean;
  /** It is taking its waiting shape's place. */
  arrived?: boolean;
  units: StoryUnits;
  /** This week as Home draws it, for the first weeks' picture. */
  week: FirstWeekRead;
  /** Every session of the page's range, with a way back: what the picture
   *  of weeks opens. */
  sessionsLink: { to: string; returnTo: string };
}) {
  const words = useMemo(
    () => (story ? storyWords(story, units) : null),
    [story, units]
  );

  if (waiting && waitsAsBody)
    return <ProgressStorySkeleton picture={<StoryBodyWaiting />} />;

  if (waiting)
    return (
      <div role="status" aria-label="Loading" data-story-waiting="">
        <LineBar thin text={HEADLINE} className="w-4/5" />
        <LineBar thin text={HEADLINE} className="w-1/2" />
        <LineBar thin text="mt-1.5 min-h-[2lh] text-sm" className="w-11/12" />
        <div className="mt-4">
          <Skeleton className="h-[208px] w-full rounded-2xl" />
        </div>
      </div>
    );

  if (!story || !words)
    return (
      <section aria-labelledby="progress-story" data-story="none">
        <h2 id="progress-story" className={cn(HEADLINE, arrived && "part-in")}>
          {NO_STORY_HEADLINE}
        </h2>
      </section>
    );

  const { picture } = story;
  const summary = (
    <div className={cn(arrived && "part-in")}>
      {showsLiftCount(story) ? (
        <TrainingFigures story={story} units={units} />
      ) : (
        <>
          <h2 id="progress-story" className={HEADLINE}>
            {words.headline.map((part) => part.text).join("")}
          </h2>
          <p
            className="mt-1.5 text-sm text-muted-foreground text-pretty"
            data-story-evidence=""
          >
            {words.evidence}
          </p>
        </>
      )}
    </div>
  );
  return (
    <section aria-labelledby="progress-story" data-story={story.kind}>
      {picture.kind === "body" ? (
        <StoryLayout
          picture={
            <StoryBody
              picture={picture}
              label={BODY_LABEL[story.kind] ?? "Muscles used by these lifts"}
              arrived={arrived}
            />
          }
        >
          {summary}
        </StoryLayout>
      ) : (
        <>
          {summary}
          <div className={cn("mt-4", arrived && "part-in")}>
            {picture.kind === "weeks" && (
              <Link
                to={sessionsLink.to}
                state={{ returnTo: sessionsLink.returnTo }}
                onClick={() => haptic("light")}
                className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="sr-only">All sessions. </span>
                <StoryWeeks picture={picture} />
              </Link>
            )}
            {picture.kind === "distances" && (
              <StoryDistances picture={picture} unit={units.distance} />
            )}
            {picture.kind === "times" && (
              <StoryTimes picture={picture} unit={units.distance} />
            )}
            {picture.kind === "thisWeek" && (
              <DayOneWeek read={week} today={units.todayKey} />
            )}
          </div>
        </>
      )}
    </section>
  );
}
