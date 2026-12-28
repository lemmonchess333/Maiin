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
import { LineBar, Skeleton } from "@/components/LoadingSkeleton";
import SectionHeading from "@/components/ui/SectionHeading";
import type { FirstWeekRead } from "@/hooks/useFirstWeek";
import { haptic } from "@/lib/haptic";
import type { ProgressStory as Story } from "@/lib/progressStory";
import {
  NO_STORY_HEADLINE,
  storyWords,
  type StoryRow,
  type StoryUnits,
} from "@/lib/progressStoryWords";
import { cn } from "@/lib/utils";

/** What the lit body shows, for a reader who cannot see it. */
const BODY_LABEL: Partial<Record<Story["kind"], string>> = {
  stronger: "The muscles the lifts that went up work",
  both: "The muscles the lifts that went up work",
  liftUp: "The muscles the lifts that went up work",
  started: "The muscles you have trained so far",
  away: "The muscles you trained last time",
};

/** The headline's own type: a size under the figure a hero is set in, so
 *  the body and the four rows under it are on the first screen. */
const HEADLINE =
  "text-h1 font-extrabold leading-[1.08] text-balance break-words text-foreground";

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

/**
 * What Progress opens with: one true sentence about the person's training
 * and a picture made of their own sessions (`progressStory.ts` picks it,
 * `progressStoryWords.ts` words it). It is the screen's hero, so it stands
 * on the page with the largest text (DESIGN_GUIDE §14m), and everything
 * under it is quieter.
 *
 * It waits for the lifts and the runs and nothing else, because it speaks
 * for both: "stronger" never turns into "stronger and faster" a second
 * later. Until then its lines are grey and the body stands unlit where the
 * lit one will be (owner, 26 December 2026, §14bb).
 */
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

  if (waiting)
    return (
      <div role="status" aria-label="Loading" data-story-waiting="">
        <LineBar thin text={HEADLINE} className="w-4/5" />
        <LineBar thin text={HEADLINE} className="w-1/2" />
        <LineBar thin text="mt-1.5 min-h-[2lh] text-sm" className="w-11/12" />
        <div className="mt-4">
          {waitsAsBody ? (
            <StoryBodyWaiting />
          ) : (
            <Skeleton className="h-[208px] w-full rounded-2xl" />
          )}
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
  return (
    <section aria-labelledby="progress-story" data-story={story.kind}>
      <div className={cn(arrived && "part-in")}>
        <h2 id="progress-story" className={HEADLINE}>
          {words.headline.map((part, i) => (
            <span
              key={i}
              className={cn(
                part.sport === "lifting" && "text-lifting-strong",
                part.sport === "running" && "text-running-strong"
              )}
            >
              {part.text}
            </span>
          ))}
        </h2>
        <p
          /* Two lines' room whether it takes one or two, as it waits: the
             body under it never moves as the words arrive. */
          className="mt-1.5 min-h-[2lh] text-sm text-muted-foreground text-pretty"
          data-story-evidence=""
        >
          {words.evidence}
        </p>
      </div>
      <div className="mt-4">
        {picture.kind === "body" ? (
          <StoryBody
            picture={picture}
            label={BODY_LABEL[story.kind] ?? "The muscles these lifts work"}
            arrived={arrived}
          />
        ) : (
          <div className={cn(arrived && "part-in")}>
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
        )}
      </div>
    </section>
  );
}
