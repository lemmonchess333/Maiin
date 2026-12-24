import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight } from "lucide-react";
import { DayOneWeek } from "@/components/analytics/ProgressDayOne";
import {
  StoryBody,
  StoryDistances,
  StoryTimes,
  StoryWeeks,
} from "@/components/analytics/StoryPictures";
import type { FirstWeekRead } from "@/hooks/useFirstWeek";
import { haptic } from "@/lib/haptic";
import type { ProgressStory as Story } from "@/lib/progressStory";
import {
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

/** One comparison: the lift or run, what it was, what it is now. The whole
 *  row opens it. At larger text the figures drop under the name. */
function Row({ row }: { row: StoryRow }) {
  return (
    <li className="row-divider [--row-end:0px]">
      <Link
        to={row.href}
        onClick={() => haptic("light")}
        className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <span className="min-w-min flex-1">
          <span className="block text-base font-semibold text-foreground break-words">
            {row.name}
          </span>
          <span className="block text-sm text-muted-foreground text-pretty">
            {row.detail}
          </span>
        </span>
        <span className="ml-auto flex min-w-min items-center gap-3">
          <span className="flex flex-wrap items-center justify-end gap-x-1.5 font-figure tabular-nums">
            {row.from && (
              <>
                <span className="text-base text-muted-foreground">
                  {row.from}
                </span>
                <span className="sr-only"> to </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
              </>
            )}
            <span className="whitespace-nowrap text-xl font-bold text-foreground">
              {row.to}
            </span>
          </span>
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
        </span>
      </Link>
    </li>
  );
}

/**
 * What Progress opens with: one true sentence about the person's training,
 * a picture made of their own sessions, and the numbers behind it, each a
 * tap from where it came from (`progressStory.ts` picks it,
 * `progressStoryWords.ts` words it). It is the screen's hero, so it stands
 * on the flat page with the largest text (DESIGN_GUIDE §14m, §14o), and
 * everything under it is quieter.
 */
export default function ProgressStory({
  story,
  units,
  week,
  sessionsLink,
}: {
  story: Story;
  units: StoryUnits;
  /** This week as Home draws it, for the first weeks' picture. */
  week: FirstWeekRead;
  /** Every session of the page's range, with a way back: what the picture
   *  of weeks opens. */
  sessionsLink: { to: string; returnTo: string };
}) {
  const words = useMemo(() => storyWords(story, units), [story, units]);
  const { picture } = story;
  return (
    <section aria-labelledby="progress-story" data-story={story.kind}>
      <h2
        id="progress-story"
        className="text-hero font-extrabold leading-[1.05] tracking-tight text-balance break-words text-foreground"
      >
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
        className="mt-2 text-base text-muted-foreground text-pretty"
        data-story-evidence=""
      >
        {words.evidence}
      </p>
      <div className="mt-6">
        {picture.kind === "body" && (
          <StoryBody
            picture={picture}
            label={BODY_LABEL[story.kind] ?? "The muscles these lifts work"}
          />
        )}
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
      {words.rows.length > 0 && (
        <ul className="mt-4">
          {words.rows.map((row) => (
            <Row key={row.key} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}
