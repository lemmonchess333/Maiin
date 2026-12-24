import { ChevronLeft, ChevronRight } from "lucide-react";
import SectionHeading from "@/components/ui/SectionHeading";
import Sparkline from "@/components/analytics/Sparkline";
import { haptic } from "@/lib/haptic";

/** Analytics' four deeper pages (DS3). The overview answers "how is it
 *  going"; each page holds one discipline's charts, which used to stack
 *  into one scroll about 4,700 px tall on a phone. */
export type AnalyticsPage = "lifting" | "running" | "body" | "food";

const ANALYTICS_PAGES: Record<
  AnalyticsPage,
  { title: string; detail: string }
> = {
  lifting: { title: "Lifting", detail: "Volume, sessions, muscles" },
  running: { title: "Running", detail: "Distance, pace, races" },
  body: { title: "Body", detail: "Weight trend" },
  food: { title: "Food", detail: "Calories, macros, balance" },
};

const ORDER: AnalyticsPage[] = ["lifting", "running", "body", "food"];

/** A page's row: its line, and the figure and shape of what it charts. */
export interface GoDeeperRow {
  detail: string;
  /** Empty when the figure is deliberately hidden (hide-the-number). */
  value?: string;
  unit?: string;
  series?: readonly number[];
  color?: string;
}

/** The overview's way into the four pages: ruled rows on the page, each
 *  the page's name over one line, the figure it charts with its shape, and
 *  a chevron. The line is what the page holds for this user when there is
 *  something (`goDeeperRows`), otherwise what it holds at all. */
export default function AnalyticsGoDeeper({
  onOpen,
  rows = {},
}: {
  onOpen: (page: AnalyticsPage) => void;
  rows?: Partial<Record<AnalyticsPage, GoDeeperRow>>;
}) {
  return (
    <section aria-label="Go deeper" className="space-y-1">
      <SectionHeading>Go deeper</SectionHeading>
      <ul className="@container divide-y divide-border">
        {ORDER.map((page) => {
          const { title, detail } = ANALYTICS_PAGES[page];
          const row = rows[page];
          return (
            <li key={page}>
              {/* The figure drops under the words when the two no longer
                  fit side by side (larger text on a small phone). */}
              <button
                type="button"
                onClick={() => {
                  haptic();
                  onOpen(page);
                }}
                className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-3 text-left transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <span className="min-w-min flex-1">
                  <span className="block text-base font-semibold text-foreground break-words">
                    {title}
                  </span>
                  <span className="block text-sm text-muted-foreground text-pretty">
                    {row?.detail ?? detail}
                  </span>
                </span>
                {row?.series && row.color && (
                  /* A glance at the shape, not the figure: it gives its
                     room to the words once the list is under 20em. */
                  <Sparkline
                    values={row.series}
                    color={row.color}
                    entranceId={`go-deeper-${page}`}
                    className="shrink-0 @max-[20em]:hidden"
                  />
                )}
                {/* The figure and the chevron move as one, so a wrapped
                    row does not leave the chevron alone on a line. */}
                <span className="ml-auto flex min-w-min items-center gap-3">
                  {row?.value && (
                    <span className="text-right">
                      <span className="text-lg font-bold font-figure tabular-nums text-foreground">
                        {row.value}
                      </span>
                      {row.unit && (
                        <span className="text-sm text-muted-foreground">
                          {" "}
                          {row.unit}
                        </span>
                      )}
                    </span>
                  )}
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A deeper page's way back to the overview. */
export function AnalyticsBackRow({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic();
        onBack();
      }}
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <ChevronLeft className="size-4" aria-hidden="true" />
      Overview
    </button>
  );
}
