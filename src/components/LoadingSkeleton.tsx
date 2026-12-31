import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import StoryLayout from "@/components/analytics/StoryLayout";
import TwoPanes, { Pane } from "@/components/ui/TwoPanes";

interface SkeletonProps {
  className?: string;
  /** Stagger delay index (0-4) for sequential appearance */
  stagger?: number;
}

export function Skeleton({ className, stagger }: SkeletonProps) {
  return (
    <div
      role="status"
      aria-label="Loading"
      aria-live="polite"
      className={cn(
        // Never wider than its box: a placeholder's width is in rem, so at
        // 2x text a `w-40` bar (320px) ran off a 320px phone's screen.
        // Before `className`, so a placeholder placed absolutely keeps its place.
        "relative overflow-hidden",
        "ds-skeleton max-w-full rounded-lg bg-muted dark:bg-muted/60",
        className
      )}
      style={{
        /* The stagger offsets each block's place in the pulse (the
           `.ds-skeleton` animation in animations.css), so a column breathes
           in sequence. It must never hide a block: an opacity of 0 here,
           filled `forwards` into a keyframe with no end state, leaves every
           staggered block invisible under Reduce Motion, a blank Home and
           feed while loading (skeletonReducedMotion.test.tsx). */
        animationDelay: stagger != null ? `${stagger * 80}ms` : undefined,
      }}
    />
  );
}

export function CardSkeleton({ stagger = 0 }: { stagger?: number }) {
  return (
    <div
      className="bg-card rounded-2xl p-4 space-y-3 surface-flat"
      style={{ animationDelay: `${stagger * 80}ms` }}
    >
      <Skeleton className="h-4 w-1/3" stagger={stagger} />
      <Skeleton className="h-8 w-full" stagger={stagger + 1} />
      <Skeleton className="h-4 w-2/3" stagger={stagger + 2} />
    </div>
  );
}

export function ChartSkeleton({ stagger = 0 }: { stagger?: number }) {
  return (
    <div
      className="bg-card rounded-2xl p-4 space-y-3 surface-flat"
      style={{ animationDelay: `${stagger * 80}ms` }}
    >
      <Skeleton className="h-4 w-1/4" stagger={stagger} />
      <Skeleton className="h-48 w-full rounded-lg" stagger={stagger + 1} />
    </div>
  );
}

/**
 * Matches the shape of an ActivityCard so the feed doesn't visually
 * jump when real data swaps in. Used for the initial-load state of
 * the Following and Discover feeds.
 */
export function ActivityCardSkeleton({ stagger = 0 }: { stagger?: number }) {
  return (
    <div className="bg-card rounded-2xl overflow-hidden surface-flat">
      <div className="p-4 space-y-3">
        {/* Who, then the session, then its figure beside its picture, as
            the card draws them. The picture came first here, so the card
            that arrived was another one. */}
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" stagger={stagger} />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-24" stagger={stagger + 1} />
            <Skeleton className="h-2.5 w-14" stagger={stagger + 1} />
          </div>
        </div>
        <Skeleton className="h-4 w-2/3" stagger={stagger + 2} />
        <div className="flex items-center justify-between gap-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-9 w-28" stagger={stagger + 2} />
            <Skeleton className="h-3 w-32" stagger={stagger + 2} />
          </div>
          <Skeleton
            className="size-[96px] shrink-0 rounded-xl"
            stagger={stagger + 2}
          />
        </div>
        {/* Kudos / comment row */}
        <div className="flex items-center gap-4 pt-2">
          <Skeleton className="h-6 w-14 rounded-full" stagger={stagger + 3} />
          <Skeleton className="h-6 w-14 rounded-full" stagger={stagger + 3} />
        </div>
      </div>
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" stagger={0} />
        <Skeleton className="h-4 w-32" stagger={1} />
      </div>
      {/* In Home's two panes on the iPhone Duo's inner display open on its
          side (DESIGN_DECISIONS §14aa), in this placeholder's own 24 px
          rhythm, so the page arriving moves nothing across. One column on
          a phone, as before. */}
      <TwoPanes className="space-y-6">
        <Pane className="space-y-6">
          <Skeleton className="h-16 w-full rounded-xl" stagger={2} />
          <CardSkeleton stagger={3} />
        </Pane>
        <Pane className="space-y-6">
          <ChartSkeleton stagger={5} />
          <CardSkeleton stagger={7} />
        </Pane>
      </TwoPanes>
    </div>
  );
}

/*
 * Route-shaped page-load skeletons (the app-root Suspense fallback).
 *
 * These use `Bar`, NOT `Skeleton` above: `Skeleton` fills with
 * `bg-muted`, which is ~the same colour as the grouped page background —
 * so a block placed directly on the page (a title, a pill row) is
 * invisible. `Bar` fills with a translucent `foreground` tint that
 * contrasts on BOTH the page background and the white card surface, and
 * uses Tailwind's built-in `motion-safe:animate-pulse`.
 */
/** A block the size of what it stands for: a picture, a button, a bar.
 *  Its size is the caller's, in the class. */
export function Bar({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "motion-safe:animate-pulse rounded-lg bg-foreground/[0.07] dark:bg-foreground/[0.10]",
        className
      )}
      style={style}
    />
  );
}

function SkelCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "bg-card rounded-2xl p-4 space-y-3 surface-flat",
        className
      )}
    >
      {children}
    </div>
  );
}

/** Bar's fill, for a placeholder that is text rather than a block. */
const BAR_FILL =
  "motion-safe:animate-pulse rounded-lg bg-foreground/[0.07] dark:bg-foreground/[0.10]";

/**
 * A placeholder for one line of text, set in that line's own classes
 * (Pol1). It is a no-break space in the line's type, so it is exactly one
 * line of it tall and grows with the reader's text size as the line will.
 * A bar sized in pixels matched one text size and moved everything under
 * it at every other.
 *
 * It gives way as the words would wrap: beside something else in a row,
 * the line may be narrower than its bar (`min-w-0`), and the bar is never
 * wider than the line. Without that, a bar sized in rem ran off a 320 px
 * screen at 2× text.
 */
export function LineBar({
  text,
  className,
  as: Tag = "p",
  thin = false,
}: {
  /** The classes of the line it stands for: its size, weight, leading. */
  text?: string;
  /** The placeholder's own width and shape. */
  className?: string;
  as?: "p" | "span";
  /** A slim bar down the middle of the line rather than one that fills it:
   *  a grey line where words will be, on the flat page (§14bb). The line is
   *  as tall either way. */
  thin?: boolean;
}) {
  return (
    <Tag aria-hidden className={cn(Tag === "span" && "block", "min-w-0", text)}>
      <WordBar
        className={cn(
          thin && "h-[0.75em] rounded-full align-middle",
          className
        )}
      />
    </Tag>
  );
}

/**
 * `LineBar`'s bar alone, for a figure inside a line the caller draws
 * itself (a number a size up from the words beside it): put it where the
 * figure goes, in the figure's own element, and the line is as tall as
 * the real one.
 */
export function WordBar({ className }: { className?: string }) {
  return (
    /* Top-aligned, so the line is its leading and nothing more: on the
       baseline, the bar's own descent space made each line a pixel taller
       than the text it stands for. */
    <span
      aria-hidden
      className={cn("inline-block max-w-full align-top", BAR_FILL, className)}
    >
      {"\u00a0"}
    </span>
  );
}

/**
 * A placeholder for words in a line that is otherwise drawn: a figure in
 * a sentence, a count beside its noun. It is set in the line's own type
 * with stand-in characters that cannot be seen, so the line is as tall,
 * and the placeholder as wide, as the words it holds the place of, at any
 * text size. `children` is a stand-in of about the real words' length.
 */
export function SkeletonText({
  children,
  className,
  ...rest
}: {
  children: string;
  className?: string;
} & Omit<HTMLAttributes<HTMLSpanElement>, "children" | "className">) {
  return (
    <span
      {...rest}
      aria-hidden="true"
      className={cn(
        "ds-skeleton select-none rounded bg-muted text-transparent dark:bg-muted/60",
        className
      )}
    >
      {children}
    </span>
  );
}

/** `Skeleton`'s fill, for words and blocks held in place. */
const HELD_FILL = "ds-skeleton rounded bg-muted dark:bg-muted/60";

/**
 * A line's words, or their place while what they say is being read: the
 * same words, unseen and unread, under a placeholder's fill. The line then
 * wraps where it will wrap and is as tall as it will be, at any width and
 * text size. `on` holds the place; off, the children are drawn as they
 * are, so one piece of markup serves both states. The children may carry
 * their own markup (a figure in tabular digits inside a sentence).
 */
export function Held({ on, children }: { on: boolean; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <span aria-hidden="true" className={cn("select-none", HELD_FILL)}>
      <span className="invisible">{children}</span>
    </span>
  );
}

/** The same for a block (a row of figures, a bar): its own layout, unseen,
 *  under one fill. */
export function HeldBlock({
  on,
  children,
}: {
  on: boolean;
  children: ReactNode;
}) {
  if (!on) return <>{children}</>;
  return (
    <div aria-hidden="true" className="relative">
      <div className="invisible">{children}</div>
      <div className={cn("absolute inset-0", HELD_FILL)} />
    </div>
  );
}

/**
 * Words holding a sentence's place, in the bars' own fill. Never shown or
 * read out: they are there to wrap. A sentence runs to as many lines as
 * the card is narrow and the reader's text is large, which a bar of one
 * line cannot follow.
 */
function SentenceBar({ children }: { children: string }) {
  return (
    <span
      className={cn(
        BAR_FILL,
        "select-none box-decoration-clone text-transparent"
      )}
    >
      {children}
    </span>
  );
}

/** A steady week's sentences on the Performance lead, as the card writes
 *  them (`performanceLine`, `performanceWeekBreakdown`): what its
 *  placeholder wraps like. `PerformanceSection.test.tsx` keeps the two
 *  that are fixed words the card's own. */
const PERFORMANCE_STAND_IN = {
  line: "You trained more than your usual week",
  details: [
    "4 sessions · usual week 13.7k kg",
    "3 runs · longest 14.2 km · usual week 28.0 km",
  ],
  takeMore: "No sign to ease off. Carry on with your plan",
} as const;

/**
 * The Performance lead's shape while its week loads (Pol1): the window
 * and the score, the verdict and its line, lifting and running against
 * the usual week (App1 Q10), then whether to take more, each in the box
 * it holds the place of. A shorter placeholder drops the range pills and
 * everything under them when the week lands. The steady state is what it
 * copies: a new account's empty card is shorter, and someone who trains
 * one sport has one row.
 *
 * The boxes are the card's own (`PerformanceSection`, `LoadAgainstUsual`),
 * line for line, because two of them are taller than their words: the
 * score's figure is a size up from the words beside it, which makes that
 * line 20 px of 16 px type, and a row's name is set on the dot before it,
 * which drops it 5 px beside its figure and makes the row 25 px. Drawn as
 * plain bars, and without the last line, the placeholder was 42 px
 * shorter than the card, and the card landing pushed the range that far
 * down. `PerformanceSection.test.tsx` holds the two to the same lines.
 *
 * Its three sentences are held by words, not bars (`SentenceBar`): on a
 * narrow phone, or at larger text, the card's sentences run to a second
 * line and a one-line bar left the placeholder short again (76 px at
 * 135% text). The words are the steady week's own, so they wrap where
 * the card's will.
 */
export function PerformanceCardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-skeleton="performance-card"
      className="bg-card card-shadow rounded-2xl p-4 space-y-4"
    >
      {/* The window and the score, the verdict and its line, each in its
          own type. The verdict steps down with the card's width as the
          real one does. */}
      <div className="@container space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <LineBar text="text-xs font-semibold" className="w-20" />
          <p aria-hidden className="text-xs font-semibold">
            <span className="text-sm font-bold font-mono tabular-nums">
              <span
                className={cn(
                  "inline-block max-w-full align-top",
                  BAR_FILL,
                  "w-16"
                )}
              >
                {" "}
              </span>
            </span>
          </p>
        </div>
        <LineBar
          text="text-h2 supports-[container-type:inline-size]:text-[length:min(var(--text-h2),17cqi)] font-extrabold leading-[1.05]"
          className="w-48 max-w-full"
        />
        <p aria-hidden className="text-sm">
          <SentenceBar>{PERFORMANCE_STAND_IN.line}</SentenceBar>
        </p>
      </div>
      {/* Lifting and running against the usual week: a name after its
          dot and a figure, the bar, and the line under it. */}
      <div className="space-y-4">
        {PERFORMANCE_STAND_IN.details.map((detail) => (
          <div key={detail} className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span
                aria-hidden
                className="inline-flex items-center gap-2 text-sm font-semibold"
              >
                <span className={cn(BAR_FILL, "size-2 rounded-full")} />
                <span className={cn(BAR_FILL, "w-14")}>{" "}</span>
              </span>
              <LineBar
                as="span"
                text="text-base font-bold font-mono tabular-nums"
                className="w-14"
              />
            </div>
            <Bar className="h-2 w-full rounded-full" />
            <p aria-hidden className="text-xs">
              <SentenceBar>{detail}</SentenceBar>
            </p>
          </div>
        ))}
      </div>
      {/* Whether to take more: the card's last line. */}
      <p aria-hidden className="text-sm font-semibold">
        <SentenceBar>{PERFORMANCE_STAND_IN.takeMore}</SentenceBar>
      </p>
    </div>
  );
}

/**
 * Social's Circles card while the list of Circles loads: an icon tile, a
 * title, two lines of words and two buttons, the card an account with no
 * Circle meets (every account starts there). The list arrives after the
 * rest of the Together tab's reads, seconds after the heading on a phone,
 * and a bare block in the page's grey reads as an empty box for all that
 * time. The buttons sit side by side while they fit and stack on a narrow
 * card, as the real ones do.
 */
export function CirclesCardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-skeleton="circles-card"
      className="@container rounded-2xl bg-card p-4 space-y-3 surface-flat"
    >
      <div className="flex items-start gap-2.5">
        <Bar className="mt-0.5 size-4 shrink-0 rounded" />
        <div className="min-w-0 flex-1">
          <LineBar text="text-sm font-semibold" className="w-2/5" />
          <div className="mt-1">
            <LineBar text="text-xs" className="w-full" />
            <LineBar text="text-xs" className="w-3/4" />
          </div>
        </div>
      </div>
      <div className="flex gap-2 @max-[18em]:flex-col">
        <Bar className="h-[44px] flex-1 rounded-full" />
        <Bar className="h-[44px] flex-1 rounded-full" />
      </div>
    </div>
  );
}

/**
 * The range card's shape while the range loads (Pol1): its title and the
 * line under it, three figures with their change, the bar chart at its
 * own proportions, its dates and its key, so the chart arriving moves
 * nothing under it.
 */
export function PeriodSummarySkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-skeleton="period-summary"
      className="bg-card surface-flat rounded-2xl p-4 space-y-4"
    >
      <div>
        <LineBar text="text-h3 font-semibold" className="w-32" />
        <LineBar text="text-sm" className="w-48" />
      </div>
      <div className="@container -mx-2">
        <div className="grid grid-cols-3 @max-[16em]:grid-cols-1 gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="min-w-0 px-2 py-2">
              <LineBar
                as="span"
                text="text-h2 font-extrabold font-figure"
                className="w-14"
              />
              <LineBar as="span" text="text-sm" className="w-16" />
              <LineBar
                as="span"
                text="text-xs font-semibold"
                className="w-10"
              />
            </div>
          ))}
        </div>
      </div>
      <div>
        {/* PeriodSummaryCard's chart is a 300 by 88 viewBox at full width. */}
        <Bar className="w-full aspect-[300/88]" />
        <div className="mt-1 flex justify-between text-xs">
          <LineBar as="span" className="w-10" />
          <LineBar as="span" className="w-14" />
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <LineBar as="span" className="w-12" />
          <LineBar as="span" className="w-12" />
        </div>
      </div>
    </div>
  );
}

/** A segmented control's track: 44 px segments in a 0.25rem inset,
 *  which grows with the text size as the control's own does. */
function TrackBar() {
  return <Bar className="h-[calc(44px+0.5rem)] w-full rounded-full" />;
}

/** A row of N equal pills — tab strips, range selectors, chip rows. */
function PillRowSkeleton({ count }: { count: number }) {
  return (
    <div className="flex gap-2">
      {Array.from({ length: count }).map((_, i) => (
        <Bar key={i} className="h-9 flex-1 rounded-full" />
      ))}
    </div>
  );
}

/** Keep the same space from the route placeholder through the unlit
 * muscle map to the real figures. The route need not import the artwork. */
export function ProgressStorySkeleton({ picture }: { picture?: ReactNode }) {
  return (
    <div role="status" aria-label="Loading" data-skeleton="progress-story">
      <StoryLayout
        picture={
          picture ?? (
            <div className="flex justify-center gap-8">
              <Bar className="h-[184px] w-8 rounded-full opacity-60" />
              <Bar className="h-[184px] w-8 rounded-full opacity-60" />
            </div>
          )
        }
      >
        <div className="space-y-4">
          <LineBar thin text="text-h3" className="w-28" />
          {[0, 1].map((i) => (
            <div key={i}>
              <LineBar thin text="text-h1" className="w-20" />
              <LineBar thin text="text-sm" className={i ? "w-32" : "w-24"} />
            </div>
          ))}
        </div>
      </StoryLayout>
    </div>
  );
}

/** The four rows under it, in the rows' own boxes (`AnalyticsGoDeeper`). */
export function ProgressRowsSkeleton() {
  return (
    <div role="status" aria-label="Loading" data-skeleton="progress-rows">
      {[0, 1, 2, 3].map((row) => (
        <div
          key={row}
          className="row-divider flex min-h-[67px] items-center gap-3 py-2.5"
        >
          <Bar className="size-[40px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <LineBar thin text="text-base leading-snug" className="w-20" />
            <LineBar thin text="text-xs leading-snug" className="w-28" />
          </div>
          <LineBar thin text="text-h3" className="w-16" />
        </div>
      ))}
    </div>
  );
}

/** The words of Progress's first-week card (`ProgressDayOneView`), as
 *  stand-ins: set in the card's own type and never seen, so each line
 *  breaks where the card's will. `historySkeleton.test.tsx` holds them to
 *  the card's. */
const DAY_ONE_STAND_IN = {
  headline: "Your first week starts here",
  sub: "Finish your first workout and this page draws your sessions, kg lifted and km run.",
  action: "Start a workout",
} as const;

/**
 * Progress before the first session, while the page cannot yet say that
 * is where the account is: the first-week card's own shape. Seven bare
 * tracks over the day letters' discs, as the card draws its week while
 * that is read, then its two sentences and its button as stand-ins in
 * their own boxes. None of the card's words are shown, so nothing is said
 * that the reads might take back, and the card arriving moves nothing.
 */
export function ProgressDayOneSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-skeleton="progress-day-one"
      className="space-y-6 pb-10 pt-2 text-center"
    >
      <div className="mx-auto w-full max-w-[358px] space-y-3">
        <div className="grid grid-cols-7 gap-x-[6px]">
          {Array.from({ length: 7 }, (_, day) => (
            <div key={day} className="flex min-w-0 flex-col items-center gap-2">
              <span className="flex h-20 w-full flex-col justify-end">
                <span className="h-1.5 w-full rounded-full bg-muted-foreground/15 dark:bg-muted" />
              </span>
              {/* The day's letter: a disc 1.75em of its own type. */}
              <span
                aria-hidden
                className={cn(
                  BAR_FILL,
                  "aspect-square w-[1.75em] max-w-full rounded-full text-sm leading-none"
                )}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-4 px-[24px]">
        <div className="space-y-2">
          <p className="text-h3 font-semibold break-words text-balance">
            <SkeletonText>{DAY_ONE_STAND_IN.headline}</SkeletonText>
          </p>
          <p className="text-small max-w-[260px] mx-auto leading-relaxed text-pretty">
            <SkeletonText>{DAY_ONE_STAND_IN.sub}</SkeletonText>
          </p>
        </div>
        {/* The button's box: 44 px, its insets and its label's type. */}
        <span
          aria-hidden
          className="ds-skeleton inline-flex min-h-[44px] items-center justify-center rounded-full bg-muted px-[16px] text-sm font-semibold text-transparent select-none dark:bg-muted/60"
        >
          {DAY_ONE_STAND_IN.action}
        </span>
      </div>
    </div>
  );
}

/**
 * Progress while its page loads, block for block in the overview's own
 * order and rhythm (Pol1): PageShell's title, the Overview / Bests
 * switch, the story, the four rows, Performance under its heading, then
 * "This period": its heading, the range and the range card, 12 pt apart
 * under a section's extra 16 pt (owner, 28 November 2026). In any other order the whole
 * page reshuffles as it arrives. `historySkeleton.test.tsx` holds the
 * order to History's.
 *
 * `dayOne` is for an account the profile says has no counted session
 * (History's `noCountedSession`): the page then waits in the first-week
 * card's shape, and so does this: the title, the switch, the card's
 * placeholder and the four rows.
 */
export function HistorySkeleton({ dayOne = false }: { dayOne?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      {/* Match PageShell's wrapping at large text. The action can take
          a second line, so its width matters as much as its height. */}
      <div
        data-skeleton-for="title"
        aria-hidden="true"
        className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-1"
      >
        <div className="flex min-h-[44px] min-w-min flex-1 items-center text-h1 font-extrabold">
          <Held on>Progress</Held>
        </div>
        <div className="ml-auto flex max-w-full justify-end">
          <div className="-mr-[16px] flex min-h-[44px] items-center px-[16px] text-sm font-semibold">
            <Held on>All sessions</Held>
          </div>
        </div>
      </div>
      {/* FilterPills uses the slim control. Its inset is inside the 44px
          target, unlike This period's full-size track below. */}
      <div data-skeleton-for="tabs">
        <Bar className="h-[max(44px,calc(1.4em+8px))] w-full rounded-full text-sm" />
      </div>
      {dayOne ? (
        <>
          <div data-skeleton-for="day-one" className="pt-4">
            <ProgressDayOneSkeleton />
          </div>
          <div data-skeleton-for="rows">
            <ProgressRowsSkeleton />
          </div>
        </>
      ) : (
        <>
          <div data-skeleton-for="story">
            <ProgressStorySkeleton />
          </div>
          <div data-skeleton-for="rows">
            <ProgressRowsSkeleton />
          </div>
          <div data-skeleton-for="performance" className="space-y-2 pt-4">
            <LineBar text="text-h3 font-semibold" className="w-36" />
            <PerformanceCardSkeleton />
            {/* The "Score details" row under the card: 44 px. */}
            <div className="min-h-11" />
          </div>
          {/* "This period", as History draws it: its heading, the range,
              and the range card inside the same section. */}
          <div data-skeleton-for="range" className="space-y-3 pt-4">
            <LineBar text="text-h3 font-semibold" className="w-32" />
            <TrackBar />
            <div data-skeleton-for="period-summary">
              <PeriodSummarySkeleton />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Food: the day and the targets gear, then the wheel over its week and its
 *  macros, the box a meal is typed in, and the diary. Food itself keeps its
 *  own header while the meals load, so it asks for the rest alone. */
export function FoodSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      {header && (
        <div className="flex h-11 items-center justify-between">
          <Bar className="h-5 w-40" />
          <Bar className="size-5 rounded-full" />
        </div>
      )}
      <div className="food-day-card space-y-4">
        <div className="flex h-[258px] justify-center">
          <Bar className="aspect-square h-full rounded-full opacity-60" />
        </div>
        <Bar className="h-10 w-full" />
        <div className="grid grid-cols-3 gap-x-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Bar key={i} className="h-11 w-full" />
          ))}
        </div>
      </div>
      <Bar className="h-[52px] w-full rounded-xl" />
      {/* The log: its name, then rows on the page. */}
      <div>
        <Bar className="h-6 w-28" />
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3.5 py-3">
            <Bar className="size-12 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Bar className="h-4 w-2/3" />
              <Bar className="h-3.5 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Train: its title, the week's seven days, then the day's card at its own
 *  height, as dark as the photograph that lands on it (`SessionPhotoCard`),
 *  so the page arriving moves nothing much and flashes nothing. A lift's
 *  card is the short one; `tallCard` is a run's or a rest day's, which the
 *  caller knows (`rememberedTrainCard`). */
export function TrainSkeleton({ tallCard = false }: { tallCard?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="space-y-3">
        <Bar className="h-9 w-24" />
        <Bar className="h-4 w-56" />
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-1.5 pb-3">
            <Bar className="h-2.5 w-3" />
            <Bar className="size-9 rounded-full" />
          </div>
        ))}
      </div>
      <div
        data-skeleton-for="session"
        className={cn(
          "photo-hero photo-hero--card",
          !tallCard && "photo-hero--brief"
        )}
      >
        <div className="photo-hero__photo" />
      </div>
      {/* Exercise rows */}
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Bar key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/** The plan page's, and a session's own page. */
export function ProgramSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="space-y-2">
        <Bar className="h-7 w-40" />
        <Bar className="h-4 w-56" />
      </div>
      <PillRowSkeleton count={2} />
      {/* Week day selector */}
      <div className="flex justify-around">
        {Array.from({ length: 4 }).map((_, i) => (
          <Bar key={i} className="size-12 rounded-full" />
        ))}
      </div>
      {/* Exercise rows */}
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Bar key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/** Social opens on Together: its two tabs beside search and the bell, the
 *  week's challenge with its medal, and the cards under it. */
export function SocialSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="flex h-[44px] items-center gap-[12px]">
        <Bar className="h-[36px] flex-1 rounded-full" />
        <Bar className="size-[24px] rounded-full" />
        <Bar className="size-[24px] rounded-full" />
      </div>
      <div className="flex items-center gap-4">
        <Bar className="size-[126px] shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <Bar className="h-3.5 w-2/5" />
          <Bar className="h-8 w-4/5" />
          <Bar className="h-3.5 w-3/5" />
        </div>
      </div>
      <Bar className="h-2 w-full rounded-full" />
      {[0, 1].map((i) => (
        <SkelCard key={i}>
          <Bar className="h-4 w-1/3" />
          <Bar className="h-12 w-full" />
        </SkelCard>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      {/* Avatar + title row */}
      <div className="flex items-center gap-3">
        <Bar className="size-14 rounded-full" />
        <div className="flex-1 space-y-2">
          <Bar className="h-5 w-28" />
          <Bar className="h-3 w-40" />
        </div>
      </div>
      {/* List rows */}
      <div className="space-y-2">
        {Array.from({ length: 9 }).map((_, i) => (
          <Bar key={i} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

/** Fallback for routes without a bespoke shape — header + a few cards. */
export function GenericPageSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <Bar className="h-7 w-40" />
      {[0, 1, 2].map((i) => (
        <SkelCard key={i}>
          <Bar className="h-4 w-1/3" />
          <Bar className="h-8 w-full" />
          <Bar className="h-4 w-2/3" />
        </SkelCard>
      ))}
    </div>
  );
}

/**
 * Route-aware content skeleton for the in-Layout Suspense boundary
 * (keeps the bottom nav persistent while a page chunk streams in).
 * Matched on pathname so the placeholder roughly mirrors the page
 * that's about to mount — no full-screen spinner, no layout jump.
 */
export function PageContentSkeleton({
  pathname,
  progressDayOne = false,
  trainTallCard = false,
}: {
  pathname: string;
  /** The profile says the account has no counted session, so Progress
   *  waits in its first-week card's shape (`HistorySkeleton`'s `dayOne`).
   *  The caller reads the profile: this file stays free of the account. */
  progressDayOne?: boolean;
  /** Train opens on a run or a rest day today (`TrainSkeleton`). */
  trainTallCard?: boolean;
}) {
  if (pathname === "/") return <HomeSkeleton />;
  if (pathname.startsWith("/food")) return <FoodSkeleton />;
  if (pathname.startsWith("/history"))
    return <HistorySkeleton dayOne={progressDayOne} />;
  if (/^\/program\/?$/.test(pathname))
    return <TrainSkeleton tallCard={trainTallCard} />;
  if (pathname.startsWith("/program")) return <ProgramSkeleton />;
  if (pathname.startsWith("/social")) return <SocialSkeleton />;
  if (pathname.startsWith("/settings")) return <SettingsSkeleton />;
  return <GenericPageSkeleton />;
}
