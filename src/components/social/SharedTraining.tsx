import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { LineBar, Skeleton } from "@/components/LoadingSkeleton";
import TrainingGrid from "@/components/social/TrainingGrid";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import RollingNumber from "@/components/ui/RollingNumber";
import SectionHeading from "@/components/ui/SectionHeading";
import SportMark from "@/components/ui/SportMark";
import TintedIcon from "@/components/ui/TintedIcon";
import type { FeedItem } from "@/hooks/useSocialFeed";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { parseLocalDate } from "@/lib/dateHelpers";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { haptic } from "@/lib/haptic";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { distanceValue } from "@/lib/runLabels";
import {
  SHARED_WEEKS,
  sharedWeekLabel,
  sharedWeeks,
  type SharedSession,
} from "@/lib/sharedWeeks";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

/** The sessions a week shows before "Show all": more than most weeks hold,
 *  and few enough that the badges under them are still near. */
const ROWS = 7;

function Row({ session, from }: { session: SharedSession; from: string }) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const lift = session.kind === "lift";
  const figure =
    session.distanceM > 0
      ? `${distanceValue(session.distanceM, unit, 1)} ${distanceUnitLabel(unit)}`
      : session.volumeKg > 0
        ? `${Math.round(liftVolumeIn(session.volumeKg, liftUnit)).toLocaleString()} ${liftUnitLabel(liftUnit)}`
        : null;
  return (
    <li className="border-t border-border">
      <Link
        to={`/activity/${encodeURIComponent(session.postId)}`}
        state={{ from }}
        onClick={() => haptic("light")}
        className="-mx-3 flex min-h-[58px] items-center gap-3 px-3 py-2 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <TintedIcon
          icon={lift ? LiftIcon : RunIcon}
          tone={lift ? "lifting" : "running"}
          className="@max-[14em]:hidden"
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="min-w-min flex-1">
            <span className="block text-base font-semibold leading-snug text-foreground line-clamp-2 break-words">
              {session.title}
            </span>
            <span className="block text-xs text-muted-foreground">
              {formatShortWeekdayDayMonth(parseLocalDate(session.dateKey))}
            </span>
          </span>
          {figure && (
            <span className="ml-auto whitespace-nowrap text-base font-bold font-mono tabular-nums text-foreground">
              {figure}
            </span>
          )}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-[16px] shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  );
}

/** One of the week's three figures, rolling to the next week's. */
function Figure({
  value,
  text,
  unit,
}: {
  value: number;
  text: string;
  unit: string;
}) {
  return (
    <div className="px-2 text-center">
      <p className="text-h3 font-extrabold font-figure tabular-nums text-foreground">
        <RollingNumber value={value} formatted={text} />
      </p>
      <p className="mt-0.5 text-sm text-muted-foreground">{unit}</p>
    </div>
  );
}

/** The three figures side by side, or one under the other on a card too
 *  narrow for three. */
const FIGURES =
  "mt-2 grid grid-cols-3 divide-x divide-border pb-3.5 @max-[15rem]:grid-cols-1 @max-[15rem]:gap-y-3 @max-[15rem]:divide-x-0";

function Shell({
  legend,
  children,
}: {
  legend?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="shared-training" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div>
          <SectionHeading id="shared-training">Shared training</SectionHeading>
          <p className="text-xs text-muted-foreground">
            Last {SHARED_WEEKS} weeks
          </p>
        </div>
        {legend}
      </div>
      <Card
        tone="flat"
        padded={false}
        className="@container overflow-hidden px-3 pt-3"
      >
        {children}
      </Card>
    </section>
  );
}

/**
 * What a person has shared of their training, twelve weeks of it, with one
 * week open under them: its sessions, its kilometres and its kilograms, and
 * each session as a row that opens its post (owner, 26 December 2026,
 * §14bb). Only what they shared, and the words say so: a week with nothing
 * in it is "No sessions shared this week", since they may well have
 * trained.
 */
export default function SharedTraining({
  posts,
  loading,
  failed,
  onRetry,
  from,
}: {
  /** Every post of the twelve weeks (`weekPosts`). */
  posts: readonly FeedItem[];
  loading: boolean;
  failed: boolean;
  /** Left out when something else on the page already offers it. */
  onRetry?: () => void;
  /** Where a session's post comes back to. */
  from: string;
}) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const weeks = useMemo(() => sharedWeeks(posts), [posts]);
  const last = weeks.length - 1;
  /** Null is this week, so the page opens on it. */
  const [picked, setPicked] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const chosen = picked ?? last;
  const week = weeks[chosen];
  const choose = (index: number) => {
    setAll(false);
    setPicked(index);
  };
  const step = (by: number) => {
    haptic("select");
    choose(chosen + by);
  };

  if (loading)
    return (
      <Shell>
        <div role="status" aria-label="Loading shared training">
          <Skeleton className="h-[138px] w-full rounded-xl" />
          <LineBar
            thin
            text="mt-2.5 border-t border-border pt-5 text-center text-base"
            className="w-36"
          />
          <div className={FIGURES}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="px-2 text-center">
                <LineBar thin text="text-h3" className="w-10" />
                <LineBar thin text="mt-0.5 text-sm" className="w-14" />
              </div>
            ))}
          </div>
        </div>
      </Shell>
    );

  if (failed)
    return (
      <Shell>
        <div
          role={onRetry && "alert"}
          className="flex flex-wrap items-center justify-between gap-3 pb-3"
        >
          <p className="min-w-min flex-1 text-base text-muted-foreground">
            Couldn’t load these weeks.
          </p>
          {onRetry && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                haptic("light");
                onRetry();
              }}
            >
              Try again
            </Button>
          )}
        </div>
      </Shell>
    );

  const active = weeks.reduce(
    (days, w) => days + w.days.filter((d) => d.kind).length,
    0
  );
  if (active === 0)
    return (
      <Shell>
        <p className="pb-3 text-base text-muted-foreground">
          {posts.length > 0
            ? `Nothing in the last ${SHARED_WEEKS} weeks.`
            : "Nothing yet."}
        </p>
      </Shell>
    );

  const kinds = new Set(weeks.flatMap((w) => w.sessions.map((s) => s.kind)));
  const lifts = week.sessions.filter((s) => s.kind !== "run").length;
  const runs = week.sessions.filter((s) => s.kind !== "lift").length;
  const shown = all ? week.sessions : week.sessions.slice(0, ROWS);
  return (
    <Shell
      legend={
        <p className="flex items-center gap-x-3 text-sm text-muted-foreground">
          {(kinds.has("run") || kinds.has("both")) && (
            <span className="flex items-center gap-1.5">
              <SportMark kind="run" size={10} /> Run
            </span>
          )}
          {(kinds.has("lift") || kinds.has("both")) && (
            <span className="flex items-center gap-1.5">
              <SportMark kind="lift" size={11} /> Lift
            </span>
          )}
        </p>
      }
    >
      <TrainingGrid
        weeks={weeks}
        chosen={chosen}
        onChoose={choose}
        label={`${active} ${active === 1 ? "day" : "days"} with a shared session in the last ${SHARED_WEEKS} weeks`}
      />
      <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-border pt-2.5 @max-[10rem]:flex-wrap">
        <IconButton
          aria-label="Week before"
          variant="secondary"
          icon={<ChevronLeft className="size-[20px]" />}
          disabled={chosen === 0}
          onClick={() => step(-1)}
        />
        <h3
          aria-live="polite"
          className="min-w-0 flex-1 text-center text-base font-bold @max-[10rem]:order-first @max-[10rem]:basis-full"
        >
          {sharedWeekLabel(week.key)}
        </h3>
        <IconButton
          aria-label="Week after"
          variant="secondary"
          icon={<ChevronRight className="size-[20px]" />}
          disabled={chosen === last}
          onClick={() => step(1)}
        />
      </div>
      <div className={FIGURES}>
        <Figure
          value={week.sessions.length}
          text={String(week.sessions.length)}
          unit={week.sessions.length === 1 ? "session" : "sessions"}
        />
        <Figure
          value={week.distanceM}
          text={
            week.distanceM > 0 ? distanceValue(week.distanceM, unit, 1) : "0"
          }
          unit={`${distanceUnitLabel(unit)} run`}
        />
        <Figure
          value={week.volumeKg}
          text={Math.round(
            liftVolumeIn(week.volumeKg, liftUnit)
          ).toLocaleString()}
          unit={`${liftUnitLabel(liftUnit)} lifted`}
        />
      </div>
      {/* How the week split between the two, when it held both. */}
      {lifts > 0 && runs > 0 && (
        <div
          role="img"
          aria-label={`${lifts} ${lifts === 1 ? "lift" : "lifts"} and ${runs} ${runs === 1 ? "run" : "runs"}`}
          data-testid="week-split"
          className="mb-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full"
        >
          <span
            className="bg-lifting motion-safe:transition-[flex-grow] motion-safe:duration-300"
            style={{ flexGrow: lifts }}
          />
          <span
            className="bg-running motion-safe:transition-[flex-grow] motion-safe:duration-300"
            style={{ flexGrow: runs }}
          />
        </div>
      )}
      {week.sessions.length === 0 ? (
        <p className="border-t border-border py-5 text-center text-base text-muted-foreground">
          No sessions shared this week
        </p>
      ) : (
        <ul key={week.key} aria-label="Sessions" className="part-in">
          {shown.map((session) => (
            <Row key={session.postId} session={session} from={from} />
          ))}
          {shown.length < week.sessions.length && (
            <li className="border-t border-border py-1">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  haptic("light");
                  setAll(true);
                }}
              >
                Show all {week.sessions.length}
              </Button>
            </li>
          )}
        </ul>
      )}
    </Shell>
  );
}
