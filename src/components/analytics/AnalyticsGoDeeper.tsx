import { useRef, useState } from "react";
import { ChevronRight, RotateCw } from "lucide-react";
import Sparkline from "@/components/analytics/Sparkline";
import { LineBar } from "@/components/LoadingSkeleton";
import {
  BodyWeightIcon,
  FoodIcon,
  LiftIcon,
  RunIcon,
} from "@/components/icons/TroposIcons";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import TintedIcon, { type TintedIconProps } from "@/components/ui/TintedIcon";
import { useArrivedAfterLoading } from "@/hooks/useArrivedAfterLoading";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import {
  ANALYTICS_PAGES,
  type AnalyticsPage,
} from "@/components/analytics/analyticsPages";

const ORDER: AnalyticsPage[] = ["lifting", "running", "body", "food"];

const MARKS: Record<
  AnalyticsPage,
  Required<Pick<TintedIconProps, "icon" | "tone">>
> = {
  lifting: { icon: LiftIcon, tone: "lifting" },
  running: { icon: RunIcon, tone: "running" },
  body: { icon: BodyWeightIcon, tone: "body" },
  food: { icon: FoodIcon, tone: "nutrition" },
};

/** A page's row: its line, and the figure and shape of what it charts. */
export interface GoDeeperRow {
  /** Null when only the figure has something to say. */
  detail: string | null;
  /** Empty when the figure is deliberately hidden (hide-the-number). */
  value?: string;
  unit?: string;
  /** The figure as it is read aloud, where the row's short form leaves out
   *  what it is: "3 new bests in the last 7 days", "10K prediction 48:33". */
  said?: string;
  series?: readonly number[];
  color?: string;
}

/** Where a row's own reads stand: still out, in, failed, or out for longer
 *  than they should be (`useStallWatch`). */
export interface GoDeeperRead {
  state: "wait" | "ok" | "fail" | "slow";
  /** What the row waits for, in its own words: "your workouts", "all your
   *  runs" when only part of the row needs the rest. */
  what: string;
}

const READY: GoDeeperRead = { state: "ok", what: "" };

const sameRow = (a: GoDeeperRow | undefined, b: GoDeeperRow | undefined) =>
  a?.detail === b?.detail &&
  a?.value === b?.value &&
  a?.unit === b?.unit &&
  a?.said === b?.said &&
  a?.color === b?.color &&
  a?.series?.join() === b?.series?.join();

function PageRow({
  page,
  row,
  read: { state, what },
  onOpen,
  onRetry,
}: {
  page: AnalyticsPage;
  row: GoDeeperRow | undefined;
  read: GoDeeperRead;
  onOpen: () => void;
  onRetry: () => void;
}) {
  const { title, detail } = ANALYTICS_PAGES[page];
  const open = useRef<HTMLButtonElement>(null);
  /* What the row last showed stays while its read is asked again: another
     range chosen lower down the page, a pull to refresh. After a failure
     there is nothing to keep, so the retry waits in grey. */
  const [kept, setKept] = useState<{ row: GoDeeperRow | undefined } | null>(
    state === "ok" ? { row } : null
  );
  if (state === "ok" && (!kept || !sameRow(kept.row, row))) setKept({ row });
  if (state === "fail" && kept) setKept(null);
  const shown = state === "ok" ? { row } : state === "fail" ? null : kept;
  const waiting = state === "wait" && !shown;
  const lost = state === "fail" || (state === "slow" && !shown);
  const { arrived } = useArrivedAfterLoading(waiting);
  const words =
    state === "fail"
      ? `Couldn’t load ${what}`
      : lost
        ? "Taking longer than usual"
        : (shown?.row?.detail ?? detail);
  const figure = shown?.row;
  const come = arrived && "part-in";

  return (
    <li
      className="row-divider relative -mx-2 flex min-h-[67px] items-center gap-2.5 rounded-lg px-2 py-2.5 transition-colors [--row-end:8px] [--row-start:8px] has-[[data-open]:active]:bg-muted"
      data-read={state}
    >
      {/* The icon gives its room to the words once the list is under 15em
          (larger text on a small phone). */}
      <TintedIcon {...MARKS[page]} className="@max-[15em]:hidden" />
      {/* The words are the row's button, and it covers the row. A row that
          didn't load has a second one over it, to read again. What no
          longer fits beside the words drops under them. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <button
          ref={open}
          type="button"
          data-open=""
          onClick={() => {
            haptic();
            onOpen();
          }}
          className="flex min-w-[min(100%,7rem)] flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-left after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
        >
          <span className="min-w-[min(100%,7rem)] flex-1">
            <span className="block text-base font-semibold leading-snug text-foreground break-words">
              {title}
            </span>
            {waiting ? (
              <LineBar
                thin
                as="span"
                text="text-xs leading-snug"
                className="w-28"
              />
            ) : (
              <span
                className={cn(
                  "block text-xs leading-snug text-muted-foreground text-pretty",
                  come
                )}
              >
                {words}
              </span>
            )}
          </span>
          {waiting && (
            <LineBar
              thin
              as="span"
              text="ml-auto text-h3 font-bold"
              className="w-16"
            />
          )}
          {figure && (figure.series || figure.value) && (
            <span className={cn("ml-auto flex items-center gap-1.5", come)}>
              {figure.series && figure.color && (
                /* A glance at the shape, not the figure: it gives its room
                   to the words once the list is under 20em. */
                <Sparkline
                  values={figure.series}
                  color={figure.color}
                  width={36}
                  height={22}
                  entranceId={`go-deeper-${page}`}
                  className="shrink-0 @max-[20em]:hidden"
                />
              )}
              {figure.said && <span className="sr-only">{figure.said}</span>}
              {figure.value && (
                <span
                  aria-hidden={figure.said ? true : undefined}
                  className="min-w-[54px] text-right"
                >
                  <span className="text-h3 font-bold font-figure text-foreground">
                    {figure.value}
                  </span>
                  {figure.unit && (
                    <span className="text-sm font-medium text-muted-foreground">
                      {" "}
                      {figure.unit}
                    </span>
                  )}
                </span>
              )}
            </span>
          )}
        </button>
        {lost && (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              if (state === "slow") {
                /* These lists are live and have no way to be asked again
                   from here; opening the page anew starts them. */
                window.location.reload();
                return;
              }
              // This button goes as the read starts: its row keeps focus.
              open.current?.focus({ preventScroll: true });
              onRetry();
            }}
            className={cn(
              "relative z-10 ml-auto flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-[12px] text-sm font-semibold text-foreground chip-edge",
              "before:absolute before:-inset-[4px] before:content-['']",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              PRESS_BUTTON
            )}
          >
            <RotateCw className="size-[14px] shrink-0" aria-hidden="true" />
            <span>
              {state === "slow" ? "Reload" : "Try again"}{" "}
              <span className="sr-only">to load {what}</span>
            </span>
          </button>
        )}
      </span>
      <ChevronRight
        className="size-[16px] shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </li>
  );
}

/**
 * The way into Progress's four pages, right under the story: the page's
 * icon on its own tint, its name over one line, the figure it charts with
 * its shape, and a chevron (owner, 26 December 2026, §14bb). The line is
 * what the page holds for this person when there is something
 * (`goDeeperRows`), otherwise what it holds at all.
 *
 * Each row waits for its own reads and no other's: the four are there and
 * open from the first moment, and each figure comes in where its grey shape
 * was. A read that failed is said on its row, with the way to try it again,
 * and the rest of the page is left alone.
 */
export default function AnalyticsGoDeeper({
  onOpen,
  onRetry = () => {},
  rows = {},
  reads = {},
}: {
  onOpen: (page: AnalyticsPage) => void;
  onRetry?: (page: AnalyticsPage) => void;
  rows?: Partial<Record<AnalyticsPage, GoDeeperRow>>;
  reads?: Partial<Record<AnalyticsPage, GoDeeperRead>>;
}) {
  const lost = ORDER.flatMap((page) => {
    const read = reads[page];
    return read?.state === "fail" ? [read.what] : [];
  });
  return (
    <section aria-label="Lifting, running, body and food">
      <ul className="@container">
        {ORDER.map((page) => (
          <PageRow
            key={page}
            page={page}
            row={rows[page]}
            read={reads[page] ?? READY}
            onOpen={() => onOpen(page)}
            onRetry={() => onRetry(page)}
          />
        ))}
      </ul>
      <p role="status" className="sr-only">
        {lost.length > 0 && `Couldn’t load ${lost.join(" or ")}.`}
      </p>
    </section>
  );
}
