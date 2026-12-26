/**
 * Twelve weeks of what a person shared, and the week you pick listed under
 * it (mockup). Built from the posts the profile has already read, so it can
 * only ever show a session they shared with the reader.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import SectionHeading from "@/components/ui/SectionHeading";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import type { FeedItem } from "@/hooks/useSocialFeed";
import { createdAtMs } from "@/lib/activityFeedItem";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { postPhotosOf } from "@/lib/postPhotos";
import type { ProfileDotKind, ProfileDotMatrix } from "@/lib/profileDossier";
import { distanceLabel } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import {
  formatDayMonth,
  formatShortWeekdayDayMonth,
  joinFacts,
} from "@/utils/formatters";

const RUN_MARK = "rounded-full bg-running";
const LIFT_MARK = "rotate-45 rounded-[2px] bg-lifting";

/** A day's mark: a round one for a run, a diamond for a lift, so the two
 *  are told apart by shape as well as by colour. */
function Mark({ kind, future }: { kind: ProfileDotKind; future: boolean }) {
  if (kind === "both")
    return (
      <span className="flex items-center gap-0.5">
        <span className={cn("size-[9px]", RUN_MARK)} />
        <span className={cn("size-[8px]", LIFT_MARK)} />
      </span>
    );
  if (kind === "run") return <span className={cn("size-[13px]", RUN_MARK)} />;
  if (kind === "lift") return <span className={cn("size-[11px]", LIFT_MARK)} />;
  return (
    <span
      className={cn(
        "size-[5px] rounded-full bg-muted-foreground/25",
        future && "opacity-40"
      )}
    />
  );
}

function plural(n: number, one: string) {
  return `${n} ${one}${n === 1 ? "" : "s"}`;
}

/** "21 to 27 Dec", or "28 Sep to 4 Oct" across a month. */
function weekName(first: Date, last: Date): string {
  const from =
    first.getMonth() === last.getMonth()
      ? String(first.getDate())
      : formatDayMonth(first);
  return `${from} to ${formatDayMonth(last)}`;
}

export default function ProfileSharedWeeks({
  posts,
  matrix,
}: {
  posts: readonly FeedItem[];
  matrix: ProfileDotMatrix;
}) {
  const location = useLocation();
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const weeks = useMemo(
    () =>
      matrix.weeks.map((days) => {
        const from = days[0].dateKey;
        const to = days[6].dateKey;
        const sessions = posts.filter((post) => {
          const day = localDateString(new Date(createdAtMs(post.createdAt)));
          return day >= from && day <= to;
        });
        const runs = sessions.filter((post) => post.type === "run").length;
        return {
          name: weekName(parseLocalDate(from), parseLocalDate(to)),
          sessions,
          count: joinFacts([
            runs ? plural(runs, "run") : "",
            sessions.length - runs
              ? plural(sessions.length - runs, "lift")
              : "",
          ]),
        };
      }),
    [matrix, posts]
  );
  /* Opens on the newest week with something in it. */
  const [picked, setPicked] = useState(() => {
    const newest = weeks
      .map((week) => week.sessions.length > 0)
      .lastIndexOf(true);
    return newest < 0 ? weeks.length - 1 : newest;
  });
  const week = weeks[picked];
  const step = (by: number) => {
    haptic("light");
    setPicked((at) => Math.min(weeks.length - 1, Math.max(0, at + by)));
  };

  const legend = (mark: ReactNode, word: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true">{mark}</span>
      {word}
    </span>
  );

  return (
    <section aria-labelledby="profile-weeks" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <SectionHeading id="profile-weeks">Shared sessions</SectionHeading>
        <span className="flex items-center gap-3 text-xs text-muted-foreground">
          {matrix.hasRun &&
            legend(<span className={cn("block size-2.5", RUN_MARK)} />, "Run")}
          {matrix.hasLift &&
            legend(<span className={cn("block size-2", LIFT_MARK)} />, "Lift")}
        </span>
      </div>
      <Card tone="flat" className="p-0">
        <div className="flex px-3 pt-3">
          {matrix.weeks.map((days, index) => (
            <button
              key={days[0].dateKey}
              type="button"
              aria-pressed={index === picked}
              aria-label={joinFacts([
                weeks[index].name,
                weeks[index].count || "nothing shared",
              ])}
              onClick={() => {
                haptic("light");
                setPicked(index);
              }}
              className={cn(
                "flex flex-1 flex-col items-center rounded-full border-[1.5px] py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                index === picked ? "border-foreground" : "border-transparent"
              )}
            >
              {days.map((day) => (
                <span
                  key={day.dateKey}
                  aria-hidden="true"
                  className="flex h-[19px] items-center"
                >
                  <Mark kind={day.kind} future={day.inFuture} />
                </span>
              ))}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-2">
          <IconButton
            aria-label="Week before"
            variant="ghost"
            icon={<ChevronLeft />}
            disabled={picked === 0}
            onClick={() => step(-1)}
          />
          <p
            aria-live="polite"
            className="min-w-0 text-center text-base font-semibold text-foreground"
          >
            {week.name}
            <span className="block text-xs font-normal text-muted-foreground">
              {week.count || "Nothing shared"}
            </span>
          </p>
          <IconButton
            aria-label="Week after"
            variant="ghost"
            icon={<ChevronRight />}
            disabled={picked === weeks.length - 1}
            onClick={() => step(1)}
          />
        </div>

        {week.sessions.length > 0 && (
          <ul className="border-t border-border/60">
            {week.sessions.map((post) => {
              const isRun = post.type === "run";
              const activity = post.activity;
              const photo = postPhotosOf(activity?.photos)[0];
              const Icon = isRun ? RunIcon : LiftIcon;
              const figure = isRun
                ? distanceLabel(activity?.distance ?? 0, unit)
                : `${Math.round(
                    liftVolumeIn(activity?.totalVolume ?? 0, liftUnit)
                  ).toLocaleString()} ${liftUnitLabel(liftUnit)}`;
              return (
                <li key={post.id} className="row-divider [--row-start:72px]">
                  <Link
                    to={`/activity/${encodeURIComponent(post.id)}`}
                    state={{ from: location.pathname }}
                    className="flex min-h-[60px] items-center gap-3 px-4 py-2 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  >
                    {photo ? (
                      <img
                        src={photo.url}
                        alt=""
                        className="size-11 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <Icon
                          className={cn(
                            "size-5",
                            isRun
                              ? "text-running-strong"
                              : "text-lifting-strong"
                          )}
                          aria-hidden="true"
                        />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold text-foreground">
                        {activity?.activityTitle ?? (isRun ? "Run" : "Workout")}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatShortWeekdayDayMonth(
                          new Date(createdAtMs(post.createdAt))
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-mono text-base font-semibold text-foreground">
                      {figure}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}
