import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import type { MouseEvent } from "react";
import { cameFromInApp } from "@/lib/backNavigation";
import {
  CalendarDays,
  ChevronDown,
  CloudUpload,
  Search,
  X,
} from "lucide-react";
import PageShell from "@/components/ui/PageShell";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import SectionHeading from "@/components/ui/SectionHeading";
import { BackButton } from "@/components/ui/BackButton";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { Skeleton } from "@/components/LoadingSkeleton";
import HistoryDateSheet from "@/components/analytics/HistoryDateSheet";
import { useAuthUser } from "@/lib/auth";
import { useSavedSessions } from "@/hooks/useSavedSessions";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useStallWatch } from "@/hooks/useStallWatch";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  useTrainingHistoryPosition,
  useTrainingHistoryRestore,
} from "@/hooks/useTrainingHistoryPosition";
import {
  SAVED_WORKOUTS,
  fetchSavedWorkouts,
  type Workout,
} from "@/lib/savedWorkouts";
import { SAVED_RUNS } from "@/lib/savedRuns";
import { pendingDocumentWrites } from "@/lib/offlineQueue";
import {
  historyDateLabel,
  trainingHistoryFilters,
  trainingHistorySearch,
  trainingHistorySessions,
  type HistorySession,
  type TrainingHistoryFilters,
} from "@/lib/trainingHistory";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import { computeWorkoutsWithBests } from "@/lib/workoutBests";
import {
  formatMonthYear,
  formatShortWeekdayDayMonth,
  joinFacts,
} from "@/utils/formatters";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import MiniMuscleFigure, {
  hasMuscleFigure,
} from "@/components/social/MiniMuscleFigure";

function MiniRouteThumb({
  points,
}: {
  points: ReadonlyArray<{ lat: number; lon: number; breakBefore?: boolean }>;
}) {
  const path = useMemo(() => {
    if (points.length < 2) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const p of points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const latSpan = maxLat - minLat;
    const lonSpan = maxLon - minLon;
    if (latSpan === 0 && lonSpan === 0) return null;
    const pad = 5;
    const box = 36 - pad * 2;
    const scale = Math.max(latSpan, lonSpan);
    const xOffset = pad + (box - (lonSpan / scale) * box) / 2;
    const yOffset = pad + (box - (latSpan / scale) * box) / 2;
    const segments: string[] = [];
    points.forEach((p, idx) => {
      const x = xOffset + ((p.lon - minLon) / scale) * box;
      const y = yOffset + ((maxLat - p.lat) / scale) * box;
      const cmd = idx === 0 || p.breakBefore ? "M" : "L";
      segments.push(`${cmd}${x.toFixed(1)} ${y.toFixed(1)}`);
    });
    return segments.join(" ");
  }, [points]);

  if (!path) return null;
  return (
    <svg
      viewBox="0 0 36 36"
      className="size-9"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={path}
        fill="none"
        stroke="hsl(var(--running))"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Which half of the body a session trained: its movements say. */
function halfTrained(categories: readonly string[]): "upper" | "legs" | null {
  const legs = categories.filter(
    (c) => c === "knee_dominant" || c === "hip_dominant"
  ).length;
  const upper = categories.length - legs;
  if (legs > upper) return "legs";
  return upper > legs ? "upper" : null;
}

/** What the session looked like, in 44px: the half of the body it trained,
 *  or the shape of the route. The whole figure drew a leg day and a pull
 *  day as the same 14px man. */
function SessionPicture({
  kind,
  categories,
  route,
}: {
  kind: HistorySession["kind"];
  categories?: string[];
  route?: ReadonlyArray<{ lat: number; lon: number; breakBefore?: boolean }>;
}) {
  const half = categories ? halfTrained(categories) : null;
  return (
    <span
      role="img"
      className={cn(
        "size-[44px] rounded-lg shrink-0 inline-flex justify-center overflow-hidden @max-[12rem]:hidden",
        half ? "items-start" : "items-center",
        categories
          ? "bg-muted"
          : kind === "lift"
            ? "bg-lifting/12 text-lifting-strong"
            : "bg-running/10 text-running-strong"
      )}
      aria-label={kind === "lift" ? "Lift" : "Run"}
    >
      {categories ? (
        <MiniMuscleFigure
          categories={categories}
          className={cn(
            "w-auto shrink-0",
            half ? "h-[96px]" : "h-[40px]",
            half === "legs" && "-translate-y-[46px]"
          )}
        />
      ) : route ? (
        <MiniRouteThumb points={route} />
      ) : kind === "lift" ? (
        <LiftIcon className="size-5" aria-hidden="true" />
      ) : (
        <RunIcon className="size-5" aria-hidden="true" />
      )}
    </span>
  );
}

/** No rows: what the list is drawn from before any answer. */
const NO_SESSIONS: never[] = [];

/** A click the browser takes elsewhere (a new tab or window), which the
 *  page leaves alone. */
const newTabClick = (event: MouseEvent) =>
  event.button !== 0 ||
  event.metaKey ||
  event.ctrlKey ||
  event.shiftKey ||
  event.altKey;

export default function TrainingHistory() {
  const user = useAuthUser();
  const today = useLocalDateKey();
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(
    () => trainingHistoryFilters(params, today),
    [params, today]
  );
  const search = trainingHistorySearch(filters);
  useEffect(() => {
    // An explicit period survives a detail visit that crosses midnight.
    if (location.search !== search)
      setParams(new URLSearchParams(search), {
        replace: true,
        state: location.state,
      });
  }, [location.search, location.state, search, setParams]);
  const [datesOpen, setDatesOpen] = useState(false);
  const position = useTrainingHistoryPosition(user?.uid, search);
  // Thirty at a time (XB1 call 3): each source reads the period's newest as
  // many sessions as are shown, and Show more reads thirty more, so a long
  // period never streams every route. Equal dates keep their order across
  // reads, so a page boundary never skips a same-day session. A search
  // reads the whole period: its matches can be anywhere in it, and only
  // the whole period can say there are none.
  const searching = filters.search.trim() !== "";
  const sessionWindow = {
    since: filters.from,
    until: filters.to,
    cap: searching ? undefined : position.count,
  };
  const lifts = useSavedSessions(
    SAVED_WORKOUTS,
    user?.uid,
    filters.sport === "runs" ? null : sessionWindow
  );
  const runs = useSavedSessions(
    SAVED_RUNS,
    user?.uid,
    filters.sport === "lifts" ? null : sessionWindow
  );
  const sources =
    filters.sport === "runs"
      ? [runs]
      : filters.sport === "lifts"
        ? [lifts]
        : [lifts, runs];
  const pending = sources.some((source) => !source.answered);
  const failed = sources.some((source) => source.readFailed);
  const complete = sources.every((source) => source.evidenceReady);
  /* Every source has answered, and not all of it is the server's word
     yet: this phone's own copy, or a session still waiting to sync. With
     a connection that lasts a fraction of a second on every open, so the
     page says it only when it tells the person something: the phone is
     offline, or the server has said nothing for as long as Progress waits
     before it calls a read slow (`useStallWatch`'s own wait, so the two
     pages cannot disagree). */
  const unconfirmed = !pending && !failed && !complete;
  const { isOnline } = useOnlineStatus();
  const serverSilent =
    useStallWatch({ trainingHistoryServer: unconfirmed && isOnline }).length >
    0;
  const provisional = unconfirmed && (!isOnline || serverSilent);
  /* The rows are drawn from one answer of every source on show, to one
     question. A new question (a filter, Show more, Try again) is answered
     by each source in its own time, and rows drawn from the first answer
     alone are pushed apart when the second lands. So while a question is
     out the list keeps the last full answer and as many rows as it was
     showing, and when there is none (the page has just opened, or the
     view adds a sport not read yet) it keeps the placeholder. */
  const answer = useMemo(
    () => ({
      uid: user?.uid,
      sport: filters.sport,
      lifts: lifts.items,
      runs: runs.items,
      count: position.count,
    }),
    [user?.uid, filters.sport, lifts.items, runs.items, position.count]
  );
  const [settled, setSettled] = useState<typeof answer | null>(null);
  if (!pending && settled !== answer) setSettled(answer);
  const held =
    settled &&
    settled.uid === user?.uid &&
    (settled.sport === "all" || settled.sport === filters.sport)
      ? settled
      : null;
  const drawn = pending ? held : answer;
  const liftItems: typeof lifts.items = drawn?.lifts ?? NO_SESSIONS;
  const runItems: typeof runs.items = drawn?.runs ?? NO_SESSIONS;
  const shownCount = Math.min(drawn?.count ?? position.count, position.count);
  const sessions = useMemo(
    () => trainingHistorySessions(liftItems, runItems, filters, unit, liftUnit),
    [liftItems, runItems, filters, unit, liftUnit]
  );
  /* Nothing to draw, and an answer is still on its way: the first one, or
     the server's word on a period this phone holds nothing for. Its own
     copy cannot say the period is empty. */
  const waiting =
    sessions.length === 0 && (pending || (unconfirmed && !provisional));
  // An empty period offers the last session: one newest read of each.
  const empty = !pending && !failed && complete && sessions.length === 0;
  // Of the kind shown: a Runs view jumps to the last run, not a lift.
  const lastLift = useSavedSessions(
    SAVED_WORKOUTS,
    user?.uid,
    empty && !searching && filters.sport !== "runs" ? { latest: 1 } : null
  );
  const lastRun = useSavedSessions(
    SAVED_RUNS,
    user?.uid,
    empty && !searching && filters.sport !== "lifts" ? { latest: 1 } : null
  );
  const lastDay = [lastLift.items[0]?.date, lastRun.items[0]?.day]
    .filter((day): day is string => !!day && day < filters.from)
    .sort()
    .at(-1);
  /* Nothing of the kind shown was ever saved, by the server's word: a new
     account, for whom another date range finds nothing either. */
  const noneYet =
    empty &&
    !searching &&
    (filters.sport === "runs" ||
      (lastLift.evidenceReady && lastLift.items.length === 0)) &&
    (filters.sport === "lifts" ||
      (lastRun.evidenceReady && lastRun.items.length === 0));
  // The rows on screen that set a new best, worked out after the page.
  // Cache the full history up to the newest date we've already fetched so
  // search keystrokes and "Show more" clicks compute PR marks in memory
  // instead of re-reading the entire workouts collection every time.
  const [bestsHistory, setBestsHistory] = useState<{
    uid: string;
    newest: string;
    history: Workout[];
  } | null>(null);
  const visible = sessions.slice(0, shownCount);
  const shownLifts = liftItems.filter((w) =>
    visible.some((row) => row.key === `lift:${w.id}`)
  );
  const newestShownLift = shownLifts.reduce(
    (day, w) => (w.date > day ? w.date : day),
    ""
  );
  const bestsCovered =
    !!user?.uid &&
    !!newestShownLift &&
    bestsHistory?.uid === user.uid &&
    newestShownLift <= bestsHistory.newest;
  useEffect(() => {
    if (!user?.uid || !newestShownLift || bestsCovered) return;
    let live = true;
    fetchSavedWorkouts(user.uid, {
      since: "1970-01-01",
      until: newestShownLift,
    })
      .then((history) => {
        if (!live) return;
        setBestsHistory({ uid: user.uid, newest: newestShownLift, history });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user?.uid, newestShownLift, bestsCovered]);
  const bestsKey = shownLifts.map((w) => w.id).join();
  const bestIds = useMemo(() => {
    if (!bestsCovered || !bestsHistory || shownLifts.length === 0) {
      return new Set<string>();
    }
    return computeWorkoutsWithBests(shownLifts, bestsHistory.history);
    // shownLifts is read through its key + liftItems reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bestsCovered, bestsHistory, bestsKey, liftItems]);
  const rowsRef = useRef<HTMLDivElement>(null);
  useTrainingHistoryRestore(
    position,
    rowsRef,
    !pending,
    sessions.length,
    provisional
  );
  // A source that filled its read may hold more of the period.
  const onShow: ReadonlyArray<readonly unknown[]> =
    filters.sport === "runs"
      ? [runItems]
      : filters.sport === "lifts"
        ? [liftItems]
        : [liftItems, runItems];
  const more =
    shownCount < sessions.length ||
    (!searching && onShow.some((items) => items.length >= shownCount));
  const liftCategoriesById = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const w of liftItems) {
      const cats = Array.from(
        new Set(
          (w.exercises ?? []).map((ex) =>
            inferMovementCategory(ex.exerciseName, ex.exerciseId)
          )
        )
      );
      if (hasMuscleFigure(cats)) map.set(w.id, cats);
    }
    return map;
  }, [liftItems]);

  const runRouteById = useMemo(() => {
    const map = new Map<
      string,
      ReadonlyArray<{ lat: number; lon: number; breakBefore?: boolean }>
    >();
    for (const r of runItems) {
      if (Array.isArray(r.routePreview) && r.routePreview.length >= 2) {
        map.set(r.id, r.routePreview);
      }
    }
    return map;
  }, [runItems]);

  const noun =
    filters.sport === "runs"
      ? "run"
      : filters.sport === "lifts"
        ? "lift"
        : "session";
  const groups = new Map<string, HistorySession[]>();
  for (const session of visible) {
    const month = session.day.slice(0, 7);
    const rows = groups.get(month) ?? [];
    rows.push(session);
    groups.set(month, rows);
  }
  /* Each month's own total, from every session read for it and not only
     the rows shown so far. Two months or more: one month's is the period's,
     said above the list. Not the oldest while there is more to read, since
     the rest of that month is what is still to come. */
  const runMetresById = new Map(runItems.map((r) => [r.id, r.distance]));
  const monthTotals = new Map<string, string>();
  const months = [...groups.keys()];
  for (const month of months.length > 1
    ? more
      ? months.slice(0, -1)
      : months
    : []) {
    const inMonth = sessions.filter((row) => row.day.startsWith(month));
    const metres = inMonth.reduce((sum, row) => {
      const distance =
        row.kind === "run" ? (runMetresById.get(row.id) ?? 0) : 0;
      return sum + (Number.isFinite(distance) ? distance : 0);
    }, 0);
    monthTotals.set(
      month,
      joinFacts([
        `${inMonth.length} ${noun}${inMonth.length === 1 ? "" : "s"}`,
        ...(metres > 0
          ? [
              `${Math.round(distanceIn(metres, unit)).toLocaleString()} ${distanceUnitLabel(unit)}`,
            ]
          : []),
      ])
    );
  }
  const queued = new Set(
    user
      ? ["workouts", "runs"].flatMap((collection) =>
          pendingDocumentWrites(
            user.uid,
            `users/${user.uid}/${collection}`
          ).map(
            (entry) => `${collection === "runs" ? "run" : "lift"}:${entry.id}`
          )
        )
      : []
  );
  const entered = location.state as {
    returnTo?: unknown;
    returnState?: unknown;
  } | null;
  const returnTo = entered?.returnTo;
  const backTo =
    typeof returnTo === "string" &&
    /^(?:\/program\/plan|\/history)(?:\?[^#]*)?$/.test(returnTo)
      ? returnTo
      : "/history";
  // The screen this was opened from keeps its own state (the plan's review
  // or reset): Back returns to that entry, or, opened directly, replaces
  // this one with it, never stacking a fresh copy on top.
  const navigate = useNavigate();
  function back(event: MouseEvent) {
    if (newTabClick(event) || !cameFromInApp()) return;
    event.preventDefault();
    navigate(-1);
  }

  function change(next: Partial<TrainingHistoryFilters>) {
    const value = { ...filters, ...next };
    // Pin relative dates into the URL as soon as a filter changes, so Back is
    // still the same period after midnight or after opening an older session.
    const query = trainingHistorySearch(value);
    position.reset(query);
    setParams(new URLSearchParams(query), {
      replace: true,
      state: location.state,
    });
  }
  function retry() {
    lifts.refresh();
    runs.refresh();
  }
  const sourceName =
    lifts.readFailed && runs.readFailed
      ? "Training"
      : runs.readFailed
        ? "Run"
        : "Lift";

  return (
    <PageShell
      title="Training history"
      className="min-w-0"
      eyebrow={
        <BackButton
          to={backTo}
          state={entered?.returnState}
          replace
          onClick={back}
          label={backTo.startsWith("/program") ? "Your plan" : "Progress"}
          quiet
        />
      }
    >
      <section aria-label="Filter saved sessions" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            ariaLabel="Session type"
            value={filters.sport}
            onChange={(sport) => change({ sport })}
            /* 44pt, the dates button's height beside it, with the 36pt
               track History's other rows take. */
            size="sm"
            className="flex-1 basis-[11rem]"
            options={[
              { value: "all", label: "All" },
              { value: "lifts", label: "Lifts" },
              { value: "runs", label: "Runs" },
            ]}
          />
          <Button
            variant="secondary"
            className="max-w-full h-auto min-h-[44px] whitespace-normal py-2 text-left"
            leftIcon={<CalendarDays className="size-4 shrink-0" />}
            rightIcon={<ChevronDown className="size-4 shrink-0" />}
            onClick={() => setDatesOpen(true)}
            aria-haspopup="dialog"
          >
            {historyDateLabel(filters, today)}
          </Button>
        </div>
        <div className="relative">
          <label className="sr-only" htmlFor="history-search">
            Search sessions in this period
          </label>
          <Search
            className="absolute left-[14px] top-1/2 -translate-y-1/2 size-5 text-muted-foreground pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="history-search"
            type="search"
            className="ds-input w-full min-h-[48px] pl-[calc(24px+1.25rem)] pr-[calc(4px+2.75rem)] [&::-webkit-search-cancel-button]:hidden"
            placeholder="Search in this period"
            maxLength={120}
            value={filters.search}
            onChange={(e) => change({ search: e.target.value })}
          />
          {filters.search && (
            <IconButton
              aria-label="Clear search"
              icon={<X />}
              className="absolute right-[2px] top-1/2 -translate-y-1/2"
              onClick={() => {
                haptic("light");
                change({ search: "" });
              }}
            />
          )}
        </div>
      </section>
      {failed && (
        <ErrorState
          title={`${sourceName} history couldn’t load`}
          description={
            sessions.length
              ? "Available sessions are shown below. Retry to load the rest."
              : "Your saved sessions have not been changed. Try loading this period again."
          }
          retry={{ onClick: retry }}
        />
      )}
      {provisional && (
        <Banner
          variant="neutral"
          description="Showing saved offline sessions. This period may be incomplete until you reconnect."
          action={
            <Button variant="ghost" onClick={retry}>
              Retry
            </Button>
          }
        />
      )}
      <section
        aria-label="Saved sessions"
        className="space-y-4"
        aria-busy={pending || waiting}
      >
        {/* The count's row ends in one line that is always here, in place
            of the gap the list kept under it (`mb-0` drops that gap, and
            the line is its 1rem, growing with the text as it did). The
            words that say a read is out are set in it, so they come and
            go without moving a row. */}
        <div role="status" aria-live="polite" className="mb-0">
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <p className="text-sm font-semibold">
              {waiting
                ? "Loading sessions…"
                : failed && sessions.length === 0
                  ? "History unavailable"
                  : `${visible.length} ${noun}${visible.length === 1 ? "" : "s"}${complete && !more ? "" : " shown"}`}
            </p>
            {!waiting &&
              visible.length > 0 &&
              (() => {
                const shownKeys = new Set(visible.map((row) => row.key));
                const liftCount = visible.filter(
                  (row) => row.kind === "lift"
                ).length;
                const visibleRuns = runItems.filter((r) =>
                  shownKeys.has(`run:${r.id}`)
                );
                const runDistanceM = visibleRuns.reduce(
                  (sum, r) =>
                    sum + (Number.isFinite(r.distance) ? r.distance : 0),
                  0
                );
                const distancePart =
                  runDistanceM > 0
                    ? `${distanceIn(runDistanceM, unit).toFixed(1)} ${distanceUnitLabel(unit)}`
                    : null;
                // When only runs are shown the count heading already says "N runs",
                // so show total distance alone instead of repeating "N runs · X km".
                if (liftCount === 0 && visibleRuns.length > 0) {
                  if (!distancePart) return null;
                  return (
                    <p className="text-xs text-muted-foreground">
                      {distancePart} total
                    </p>
                  );
                }
                const parts: string[] = [];
                if (liftCount > 0) {
                  parts.push(
                    `${liftCount} ${liftCount === 1 ? "lift" : "lifts"}`
                  );
                }
                if (visibleRuns.length > 0) {
                  parts.push(
                    `${visibleRuns.length} ${visibleRuns.length === 1 ? "run" : "runs"}`
                  );
                  if (distancePart) parts.push(distancePart);
                }
                if (parts.length < 2) return null;
                return (
                  <p className="text-xs text-muted-foreground">
                    {parts.join(" · ")}
                  </p>
                );
              })()}
          </div>
          <p
            data-testid="sessions-reading"
            className="min-h-4 text-xs leading-4 text-muted-foreground"
          >
            {/* The count above already says it is loading; one line
                saying so is enough. */}
            {!waiting && pending ? "Updating this period…" : null}
          </p>
        </div>
        {waiting ? (
          <Card
            padded={false}
            size="compact"
            tone="flat"
            className="p-[12px] space-y-4"
            aria-hidden="true"
          >
            {[0, 1, 2].map((key) => (
              <div className="flex gap-3 py-3" key={key}>
                <Skeleton className="size-9 shrink-0 rounded-lg" />
                <div className="flex-1 space-y-3">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-5/6" />
                </div>
              </div>
            ))}
          </Card>
        ) : sessions.length > 0 ? (
          <>
            <div ref={rowsRef} className="space-y-4">
              {[...groups].map(([month, rows]) => (
                <section
                  key={month}
                  aria-label={formatMonthYear(parseLocalDate(`${month}-01`))}
                  className="space-y-2"
                >
                  <SectionHeading
                    size="compact"
                    action={
                      monthTotals.has(month) ? (
                        <span className="text-xs text-muted-foreground">
                          {monthTotals.get(month)}
                        </span>
                      ) : undefined
                    }
                  >
                    {formatMonthYear(parseLocalDate(`${month}-01`))}
                  </SectionHeading>
                  <Card
                    padded={false}
                    size="compact"
                    tone="flat"
                    className="overflow-hidden @container"
                  >
                    {/* Rows start at 72px: a 16px margin, the 44px picture and
                        the 12px beside it. */}
                    <ul className="[--row-start:72px]">
                      {rows.map((session) => (
                        <li
                          key={session.key}
                          className="ds-cv-history-row row-divider"
                        >
                          <Link
                            to={session.href}
                            state={{
                              trainingHistoryReturnTo: `${location.pathname}${location.search}`,
                            }}
                            onClick={(event) => {
                              if (newTabClick(event)) return;
                              position.remember(rowsRef.current);
                              haptic("light");
                              window.scrollTo({
                                top: 0,
                                behavior: "instant",
                              });
                            }}
                            className="flex min-h-[72px] items-center gap-[12px] px-[16px] py-[12px] text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                          >
                            <SessionPicture
                              kind={session.kind}
                              categories={liftCategoriesById.get(session.id)}
                              route={runRouteById.get(session.id)}
                            />
                            {/* The name and the session's number, on one line
                                while both fit; the number goes under the
                                name at larger text. */}
                            <div className="flex min-w-0 flex-1 items-center justify-between gap-x-3 gap-y-0.5 @max-[16em]:flex-col @max-[16em]:items-start">
                              <div className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-base font-semibold break-words [overflow-wrap:anywhere]">
                                  {session.title}
                                  {bestIds.has(session.id) &&
                                    session.kind === "lift" && (
                                      <span className="ml-2 text-xs font-semibold text-achievement-strong">
                                        Best
                                      </span>
                                    )}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  <time dateTime={session.day}>
                                    {/* The month over the list has the year. */}
                                    {formatShortWeekdayDayMonth(
                                      parseLocalDate(session.day)
                                    )}
                                  </time>
                                  {session.summary.length > 0 &&
                                    `\u00a0· ${joinFacts([
                                      ...session.summary,
                                      ...(session.figure || !session.note
                                        ? []
                                        : [session.note]),
                                    ])}`}
                                </span>
                                {session.notCounted && (
                                  <span className="text-xs text-muted-foreground">
                                    Saved · Not counted
                                  </span>
                                )}
                                {queued.has(session.key) && (
                                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                    <CloudUpload
                                      className="size-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    Saved on this device · Waiting to sync
                                  </span>
                                )}
                              </div>
                              {session.figure && (
                                <div className="flex shrink-0 flex-col items-end gap-0.5 @max-[16em]:flex-row @max-[16em]:items-baseline @max-[16em]:gap-2">
                                  <span className="text-base font-bold font-figure text-foreground">
                                    {session.figure.value}{" "}
                                    <span className="font-sans text-xs font-medium text-muted-foreground">
                                      {session.figure.unit}
                                    </span>
                                  </span>
                                  {session.note && (
                                    <span className="text-xs text-muted-foreground">
                                      {session.note}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Card>
                </section>
              ))}
            </div>
            {more && (
              <Button fullWidth variant="ghost" onClick={position.showMore}>
                Show more sessions
              </Button>
            )}
          </>
        ) : provisional ? (
          <EmptyState
            headline="This period isn’t fully loaded"
            sub="No matching sessions are saved offline yet. Connect and retry to check the full period."
            action={{ label: "Try again", onClick: retry }}
          />
        ) : !pending && !failed ? (
          (() => {
            const allTimeFrom = localDateString(
              addLocalDays(parseLocalDate(today), -365 * 5)
            );
            const canWidenSearch =
              filters.search.trim().length > 0 &&
              (filters.from > allTimeFrom || filters.to < today);
            if (noneYet)
              return (
                <EmptyState
                  headline={`No ${noun}s yet`}
                  sub={`Your ${noun === "session" ? "lifts and runs" : `${noun}s`} show here once you finish one.`}
                  action={{
                    label: "Go to Train",
                    onClick: () => navigate("/program"),
                  }}
                />
              );
            return (
              <EmptyState
                headline={
                  filters.search.trim()
                    ? "No matching sessions"
                    : "No saved sessions in this period"
                }
                sub={
                  canWidenSearch
                    ? "Nothing matched in this date range. Search across all your training or clear the search."
                    : filters.search.trim()
                      ? "Try another name or clear the search to see this period’s sessions."
                      : "Choose another date range to look through older training."
                }
                action={
                  canWidenSearch
                    ? {
                        label: "Search all time",
                        onClick: () => change({ from: allTimeFrom, to: today }),
                        variant: "neutral",
                      }
                    : filters.search.trim()
                      ? {
                          label: "Clear search",
                          onClick: () => change({ search: "" }),
                          variant: "neutral",
                        }
                      : lastDay
                        ? {
                            label: "Jump to your last session",
                            variant: "neutral",
                            onClick: () =>
                              change({
                                from: localDateString(
                                  addLocalDays(parseLocalDate(lastDay), -29)
                                ),
                                to: lastDay,
                              }),
                          }
                        : {
                            label: "Change dates",
                            onClick: () => setDatesOpen(true),
                            variant: "neutral",
                          }
                }
              />
            );
          })()
        ) : null}
      </section>
      {datesOpen && (
        <HistoryDateSheet
          dates={filters}
          today={today}
          onClose={() => setDatesOpen(false)}
          onApply={(dates) => {
            setDatesOpen(false);
            change(dates);
          }}
        />
      )}
    </PageShell>
  );
}
