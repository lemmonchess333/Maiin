import ShowAll from "@/components/ui/ShowAll";
import { Suspense, useMemo, useState } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import type { BestPrint } from "@/lib/historyFigures";
import { formatLoad, liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { Button } from "@/components/ui/Button";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/SegmentedControl";
import SectionHeading from "@/components/ui/SectionHeading";
import { IconButton } from "@/components/ui/IconButton";
import EmptyState from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/LoadingSkeleton";
import { Link } from "react-router-dom";
import { Trophy, ChevronRight, Search, X } from "lucide-react";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { findCatalogueExercise } from "@/lib/exercises";
import { estimate1RMRange, formatOneRepMaxRange } from "@/lib/analytics";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth } from "@/utils/formatters";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import PRCard, {
  NewRecordChip,
  type RunnerUp,
} from "@/components/analytics/PRCard";
import NewestBest from "@/components/analytics/NewestBest";
import { liftBestPhoto, runBestPhoto } from "@/lib/homePhotos";
import { samePRSet, runningPRKey, liftPRKey } from "@/lib/prSetIdentity";

const LIFT_PR_DEFAULT_LIMIT = 8;
/** Search and the muscle chips come in once there are more lifts than a
 *  glance takes in: the newest best comes first, so an older one is found by
 *  its name. */
const LIFT_FILTER_FROM = 6;

type BestsSport = "lift" | "run";
const SPORTS: SegmentedOption<BestsSport>[] = [
  { value: "lift", label: "Lifting" },
  { value: "run", label: "Running" },
];
/** No weight to show: the dash every figure without a value takes. */
const NO_VALUE = "—";

const MUSCLE_BUCKETS = [
  "All",
  "Chest",
  "Back",
  "Legs",
  "Shoulders",
  "Arms",
  "Core",
] as const;
type MuscleBucket = (typeof MUSCLE_BUCKETS)[number];

function muscleBucketFor(
  exerciseName: string
): Exclude<MuscleBucket, "All"> | null {
  const group =
    findCatalogueExercise(exerciseName)?.muscleGroup?.toLowerCase() ?? "";
  if (group.includes("chest")) return "Chest";
  if (group.includes("back") || group.includes("lat")) return "Back";
  if (
    group.includes("leg") ||
    group.includes("quad") ||
    group.includes("hamstring") ||
    group.includes("glute") ||
    group.includes("calf")
  )
    return "Legs";
  if (group.includes("shoulder") || group.includes("delt")) return "Shoulders";
  if (
    group.includes("arm") ||
    group.includes("bicep") ||
    group.includes("tricep") ||
    group.includes("forearm")
  )
    return "Arms";
  if (group.includes("core") || group.includes("ab")) return "Core";
  return null;
}

/* Hist5b pin 4 + 5 — dedicated PRs tab body. Two sport-coded
   sections (Running + Lifting), each with up to three sublabeled
   subsections:

     Lifetime    — all-time best per distance / exercise. Unit-true
                   (Hist5d Stress 20 / 36): one PR per slot, no
                   "previous best" indicator (drill-down → exercise
                   history shows the progression timeline).
     Last 30 days — rolling 30-day window so power users see recent
                   momentum without losing the lifetime anchor.
     Indoor      — treadmill / manual-distance running PRs, separate
                   from the outdoor GPS lifetime / recent lists.
                   Sublabel keeps the input-source distinct so the
                   user doesn't conflate user-entered pace with
                   GPS-verified pace.

   PR 7b layered the Recent + Indoor + cold-state design on top of
   PR 7a's lifetime-only skeleton. Cold-state return-link toast
   (PR-eligible save → toast → tap → PRs tab) lives in RunSummary
   + workout-save flows, not here.

   App1 Q15 (13 November 2026), one record book: every best a finish
   screen celebrates is a row here afterwards, from the same figures. A
   lift's new best is its exercise's row (`bestSetPerExercise`); a run's
   fastest 1K, 5K or 10K is its Fastest row; the longest run yet, and a
   first 5K, 10K, half or marathon, which is always the longest yet, is
   the Longest run row of its card, indoor runs included; and the run
   finish screen's "New best" pace chip is a Best pace row.
   `recordBook.test.ts` holds each of them. */

const BestPrintSheet = lazyRetry(() => import("./BestPrintSheet"));

interface RunningPR {
  print?: BestPrint;
  label: string;
  value: string;
  date: string;
  /** The same day as a key, to find the newest by. */
  dayKey?: string;
  isNew?: boolean;
  /** The run that holds this record, when one does. Absent on a bucket
   *  with nothing in it, where the row renders a "--" placeholder. */
  runId?: string;
  /** A Fastest row's 2nd and 3rd fastest (Run29). */
  runnersUp?: RunnerUp[];
}

interface RunningPRBuckets {
  lifetime: RunningPR[];
  recent30d: RunningPR[];
  indoor: RunningPR[];
  hasAnyIndoor: boolean;
  hasAnyRecent: boolean;
}

interface LiftPR {
  name: string;
  weight: number;
  reps: number;
  date: string;
  /** Set in the last week. The running rows always said so; the lift
   *  rows had the flag hard-wired off. */
  isNew?: boolean;
}

interface PRsTabProps {
  runningPRs: RunningPRBuckets;
  lifetimePRs: LiftPR[];
  recentLiftPRs: LiftPR[];
  hasAnyLifetimeWorkout: boolean;
  hasAnyLifetimeRun: boolean;
  loading?: boolean;
  sportMode?: "run" | "lift" | "both";
}

/** A lift's record as one figure: "180 kg × 12", "+20 kg × 5" with weight
 *  added to a bodyweight exercise, and "12 reps" with none. */
function liftFigure(pr: LiftPR, liftUnit: LiftUnit): string {
  if (!(pr.weight > 0)) return `${pr.reps} ${pr.reps === 1 ? "rep" : "reps"}`;
  const added = findCatalogueExercise(pr.name)?.equipment === "Bodyweight";
  return `${added ? "+" : ""}${formatLoad(pr.weight, liftUnit)} × ${pr.reps}`;
}

/** How much a running best says: a time over a distance, the longest
 *  distance yet, then an average pace. One good run can set all three. */
const says = (pr: RunningPR) =>
  pr.label.startsWith("Fastest") ? 2 : pr.label.startsWith("Longest") ? 1 : 0;

/** The newest running best still marked New, outdoors or in. Rows come
 *  shortest distance first, so of one run's times it is the longest's. */
function newestRunBest(running: RunningPRBuckets): RunningPR | undefined {
  return [...running.lifetime, ...running.indoor]
    .filter((pr) => pr.isNew && pr.runId && pr.dayKey)
    .reduce<RunningPR | undefined>((best, pr) => {
      if (!best) return pr;
      const later =
        pr.dayKey!.localeCompare(best.dayKey!) || says(pr) - says(best);
      return later >= 0 ? pr : best;
    }, undefined);
}

function LiftPRRow({ pr }: { pr: LiftPR }) {
  const liftUnit = useLiftUnit();
  /* A RANGE, not a point (handoff 12). This row used to render a bare
     `~N kg 1RM`, which gives an estimate inferred from a set of 15 exactly
     the same authority as one inferred from a set of 3 — and Schoenfeld p.92
     measured that spread: 7 to 24 reps to failure at the same %1RM, and one
     person's 80% being a 6RM, a 10RM and a 15RM on three exercises. Above
     ~15 reps the helper returns null and nothing is shown, because a very
     wide band is not a weaker claim than a point estimate — the reader
     anchors on its midpoint either way. */
  const e1rm = estimate1RMRange(pr.weight, pr.reps);
  const dateLabel = formatDayMonth(parseLocalDate(pr.date));
  const exercise = findCatalogueExercise(pr.name);
  const isBW = exercise?.equipment === "Bodyweight";
  return (
    <Link
      key={pr.name}
      to={`/history/exercise/${encodeURIComponent(pr.name)}`}
      onClick={() => haptic("light")}
      className="row-divider flex min-h-[44px] items-center gap-3 px-4 py-3 hover:bg-muted/40 active:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
    >
      {/* The exercise's drawing, as Train's rows and the finish screen's
          new bests show it (DS3). A faded orange bolt stood here on every
          row, whether or not anything was new. */}
      <ExerciseThumb exerciseId={exercise?.id ?? pr.name} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground truncate">
          {pr.name}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          {pr.isNew && <NewRecordChip />}
          {dateLabel}
        </p>
      </div>
      <div className="text-right flex-shrink-0 flex items-center gap-2">
        <div>
          <p className="text-sm font-bold font-mono tabular-nums text-foreground">
            {isBW && pr.weight === 0 ? (
              "BW"
            ) : isBW && pr.weight > 0 ? (
              `+${formatLoad(pr.weight, liftUnit)}`
            ) : pr.weight > 0 ? (
              formatLoad(pr.weight, liftUnit)
            ) : (
              <span className="text-muted-foreground">
                {NO_VALUE} {liftUnitLabel(liftUnit)}
              </span>
            )}{" "}
            × {pr.reps}
          </p>
          {/* No estimate on a bodyweight lift, weighted or not. The
              unweighted case was already suppressed; the weighted one
              was not, and it was the wrong half to leave in. `pr.weight`
              on a bodyweight exercise is the ADDED load only, so Epley
              over it answers a question nobody asked: a weighted pull-up
              at +20 kg x 5 rendered "~21-26 kg 1RM" directly beneath
              "+20 kg x 5", dropping the plus that marked the currency.
              The real load is the lifter's mass plus the belt, which is
              not a field this row has.

              `ExerciseHistory` — the page this row links to — already
              settled it: a bodyweight exercise is measured in reps and
              volume, and its metric toggle offers no 1RM at all. Two
              surfaces one tap apart disagreed about whether these lifts
              have a one-rep max. The record itself is unchanged and
              still fully shown above. */}
          {isBW ? null : e1rm ? (
            <p className="text-xs text-muted-foreground font-mono tabular-nums">
              ~{formatOneRepMaxRange(e1rm, liftUnit)} 1RM
            </p>
          ) : null}
        </div>
        <ChevronRight
          className="size-4 text-muted-foreground shrink-0"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

function LiftPRList({
  prs,
  title,
  subtitle,
  emptyText,
  /** Optional cap on visible rows. When the list exceeds the cap,
   *  shows a "Show all N" toggle that expands the rest. Recent-
   *  bests doesn't pass this (lists are bounded by their 30-day
   *  scope); Lifetime does (a serious lifter accumulates dozens
   *  of distinct exercises). */
  collapseAfter,
  searchable = false,
}: {
  prs: LiftPR[];
  title: string;
  subtitle: string;
  emptyText?: string;
  collapseAfter?: number;
  searchable?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [bucket, setBucket] = useState<MuscleBucket>("All");

  const showFilterControls = searchable && prs.length >= LIFT_FILTER_FROM;
  const availableBuckets = useMemo(() => {
    if (!showFilterControls) return [] as MuscleBucket[];
    const present = new Set<MuscleBucket>();
    for (const pr of prs) {
      const b = muscleBucketFor(pr.name);
      if (b) present.add(b);
    }
    return present.size > 1
      ? MUSCLE_BUCKETS.filter((b) => b === "All" || present.has(b))
      : [];
  }, [prs, showFilterControls]);

  const filtered = useMemo(() => {
    if (!showFilterControls) return prs;
    const q = query.trim().toLowerCase();
    return prs.filter((pr) => {
      if (bucket !== "All" && muscleBucketFor(pr.name) !== bucket) return false;
      if (q && !pr.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [prs, showFilterControls, query, bucket]);

  const isFiltered = query.trim().length > 0 || bucket !== "All";
  const collapsed =
    !isFiltered &&
    collapseAfter != null &&
    !expanded &&
    filtered.length > collapseAfter;
  const visible = collapsed ? filtered.slice(0, collapseAfter) : filtered;

  return (
    <div className="rounded-2xl bg-card overflow-hidden surface-flat">
      <div className="px-4 pt-4 pb-1 flex flex-wrap items-center gap-2">
        <Trophy size={16} className="text-achievement shrink-0" />
        <SectionHeading as="h3" size="compact" className="flex-1 min-w-0">
          {title}
        </SectionHeading>
        <span className="text-xs text-muted-foreground">{subtitle}</span>
      </div>
      {showFilterControls && (
        <div className="px-4 py-3 space-y-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter lifting bests"
              placeholder="Search exercises"
              className={cn("ds-input pl-9 text-sm", query && "pr-11")}
            />
            {query && (
              <IconButton
                variant="ghost"
                aria-label="Clear search"
                icon={<X className="size-4" />}
                onClick={() => {
                  haptic("select");
                  setQuery("");
                }}
                className="absolute right-0 top-1/2 -translate-y-1/2"
              />
            )}
          </div>
          {availableBuckets.length > 0 && (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
              {availableBuckets.map((option) => {
                const selected = bucket === option;
                return (
                  <Button
                    key={option}
                    type="button"
                    size="md"
                    variant="secondary"
                    aria-pressed={selected}
                    className={cn(
                      "min-h-11 shrink-0 px-3 text-xs",
                      selected &&
                        "bg-segment-selected text-segment-selected-foreground hover:bg-segment-selected/90 border-transparent"
                    )}
                    onClick={() => {
                      haptic("select");
                      setBucket(option);
                    }}
                  >
                    {option}
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {filtered.length > 0 ? (
        <>
          <div className="[--row-start:68px]">
            {visible.map((pr) => (
              <LiftPRRow key={pr.name} pr={pr} />
            ))}
          </div>
          {!isFiltered && filtered.length > (collapseAfter ?? Infinity) && (
            <div className="px-4 pb-1">
              <ShowAll
                open={expanded}
                onToggle={() => {
                  haptic("select");
                  setExpanded((v) => !v);
                }}
                count={filtered.length}
                noun="exercises"
              />
            </div>
          )}
        </>
      ) : isFiltered ? (
        <div className="px-4 py-6 space-y-2">
          <p className="text-sm text-muted-foreground">No matching exercises</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              haptic("select");
              setQuery("");
              setBucket("All");
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : emptyText ? (
        <div className="px-4 py-6">
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        </div>
      ) : null}
    </div>
  );
}

function BestsSkeleton({ cards }: { cards: number }) {
  return (
    <section
      aria-label="Loading bests"
      role="status"
      className="space-y-3 mt-4"
    >
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="rounded-2xl bg-card p-4 space-y-3 surface-flat">
          <Skeleton className="h-4 w-32 rounded" />
          <div className="space-y-2">
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </section>
  );
}

export default function PRsTab({
  runningPRs,
  lifetimePRs,
  recentLiftPRs,
  hasAnyLifetimeWorkout,
  hasAnyLifetimeRun,
  loading = false,
  sportMode = "both",
}: PRsTabProps) {
  const liftUnit = useLiftUnit();
  const [chosen, setChosen] = useState<BestsSport | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  /* Newest first: what a person comes back to see is the one they just
     set, and its New stands at the top rather than nine rows down. */
  const newestFirst = useMemo(
    () => [...lifetimePRs].sort((a, b) => b.date.localeCompare(a.date)),
    [lifetimePRs]
  );
  const hasNoPRs = !hasAnyLifetimeRun && !hasAnyLifetimeWorkout;

  const runningRecentIsDuplicate = samePRSet(
    runningPRs.lifetime,
    runningPRs.recent30d,
    runningPRKey
  );
  const liftRecentIsDuplicate = samePRSet(
    lifetimePRs,
    recentLiftPRs,
    liftPRKey
  );

  if (hasNoPRs && loading) {
    return <BestsSkeleton cards={2} />;
  }

  if (hasNoPRs) {
    const emptySub =
      sportMode === "run"
        ? "Finish your first run and every record you set lands here."
        : sportMode === "lift"
          ? "Finish your first workout and every record you set lands here."
          : "Finish your first workout or run and every record you set lands here.";
    const emptyAction =
      sportMode === "run"
        ? {
            label: "Start a run",
            href: "/program?tab=run",
            variant: "neutral" as const,
          }
        : sportMode === "lift"
          ? {
              label: "Start a workout",
              href: "/program?tab=lift",
              variant: "neutral" as const,
            }
          : {
              label: "Start a workout",
              href: "/program",
              variant: "neutral" as const,
            };
    return (
      <section aria-label="Bests" className="mt-4">
        <EmptyState
          icon={Trophy}
          headline="Your bests appear here"
          sub={emptySub}
          action={emptyAction}
        />
      </section>
    );
  }

  /* A sport with nothing yet is offered only while its read is out, and
     only to someone who trains it: "none" waits for the server's word. */
  const lifting = hasAnyLifetimeWorkout || (loading && sportMode !== "run");
  const running = hasAnyLifetimeRun || (loading && sportMode !== "lift");
  const both = lifting && running;
  const first: BestsSport = sportMode === "run" ? "run" : "lift";
  const sport: BestsSport = both ? (chosen ?? first) : lifting ? "lift" : "run";
  const waiting = sport === "run" ? !hasAnyLifetimeRun : !hasAnyLifetimeWorkout;
  const newLift = newestFirst.find((pr) => pr.isNew);
  const newRun = newestRunBest(runningPRs);
  const printable = runningPRs.lifetime.flatMap((row) =>
    row.runId && row.print ? [row.print] : []
  );

  return (
    <section aria-label="Bests" className="space-y-3 mt-4">
      {both && (
        <SegmentedControl
          ariaLabel="Sport"
          size="sm"
          options={SPORTS}
          value={sport}
          onChange={setChosen}
        />
      )}
      {waiting && <BestsSkeleton cards={1} />}
      {sport === "run" && hasAnyLifetimeRun && (
        <section aria-label="Running bests" className="space-y-3">
          {newRun && (
            <NewestBest
              to={`/run/${newRun.runId}`}
              photo={runBestPhoto(says(newRun) === 1 ? "distance" : "speed")}
              date={newRun.date}
              figure={newRun.value}
              name={newRun.label}
            />
          )}
          <PRCard
            title="Running bests"
            subtitle={
              runningRecentIsDuplicate
                ? "All-time and last 30 days · outdoor GPS only"
                : "All-time · outdoor GPS only"
            }
            prs={runningPRs.lifetime}
          />
          {printable.length > 0 && (
            <>
              <Button
                className="w-full"
                variant="secondary"
                onClick={() => setPrintOpen(true)}
              >
                Share your best
              </Button>
              {printOpen && (
                <Suspense fallback={<p role="status">Preparing image…</p>}>
                  <BestPrintSheet
                    records={printable}
                    close={() => setPrintOpen(false)}
                  />
                </Suspense>
              )}
            </>
          )}
          {runningPRs.hasAnyRecent && !runningRecentIsDuplicate && (
            <PRCard
              title="Last 30 days"
              subtitle="Your best in that time · outdoor GPS only"
              prs={runningPRs.recent30d}
            />
          )}
          {runningPRs.hasAnyIndoor && (
            <PRCard
              title="Indoor bests"
              subtitle="All-time · treadmill / manual"
              prs={runningPRs.indoor}
            />
          )}
        </section>
      )}

      {sport === "lift" && hasAnyLifetimeWorkout && (
        <section aria-label="Lifting bests" className="space-y-3">
          {newLift && (
            <NewestBest
              to={`/history/exercise/${encodeURIComponent(newLift.name)}`}
              photo={liftBestPhoto({
                name: newLift.name,
                category: findCatalogueExercise(newLift.name)?.category,
              })}
              date={formatDayMonth(parseLocalDate(newLift.date))}
              figure={liftFigure(newLift, liftUnit)}
              name={newLift.name}
            />
          )}
          <LiftPRList
            prs={newestFirst}
            title="Lifting bests"
            subtitle={
              liftRecentIsDuplicate ? "All-time and last 30 days" : "All-time"
            }
            emptyText="Log your first workout to set your first bests."
            collapseAfter={LIFT_PR_DEFAULT_LIMIT}
            searchable
          />
          {recentLiftPRs.length > 0 && !liftRecentIsDuplicate && (
            <LiftPRList
              prs={recentLiftPRs}
              title="Last 30 days"
              subtitle="Your best in that time"
            />
          )}
        </section>
      )}
    </section>
  );
}
