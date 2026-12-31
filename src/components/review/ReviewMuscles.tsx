import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ReviewSession } from "@/lib/reviewWeek";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { alignWeekPhotos } from "./alignWeekPhotos";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftVolumeIn, liftUnitLabel } from "@/lib/liftLoad";
import { distanceLabel } from "@/lib/runLabels";
import { haptic } from "@/lib/haptic";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import MuscleMapLegend from "@/components/muscles/MuscleMapLegend";
import SlideFoot from "@/components/review/SlideFoot";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { ANATOMY_TIERS } from "@/lib/anatomyPaths";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import { MUSCLE_GROUPS, mostWorkedLine, workedWords } from "@/lib/reviewWeek";
import type { SessionMuscleRow } from "@/lib/sessionMuscleMap";

/**
 * The weekly review's muscles page (owner, 26 December 2026): how many
 * muscle groups the week's lifts worked, which did the most, and the two
 * figures with them lit as an exercise's drawing lights them, dark for main
 * work and light for helping. What was done, never what was missed: the
 * week against its range is Progress's (§14n rule 47).
 */
export default function ReviewMuscles({
  sessions = [],
  active = false,
  rows,
  foot,
}: {
  sessions?: readonly ReviewSession[];
  active?: boolean;
  rows: readonly SessionMuscleRow[];
  foot: ReactNode;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  useLayoutEffect(() => {
    if (active && !reduced && strip.current)
      return alignWeekPhotos(strip.current);
  }, [active, reduced]);
  const most = mostWorkedLine(rows);
  const all = rows.length === MUSCLE_GROUPS;
  const looks = sessionLooks(rows);
  const shown = new Set([...looks.values()].map((look) => look.tier));
  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-h1 font-extrabold text-foreground text-balance">
        You worked{" "}
        <span className="whitespace-nowrap font-figure text-lifting-strong">
          {all ? `all ${MUSCLE_GROUPS}` : `${rows.length} of ${MUSCLE_GROUPS}`}
        </span>{" "}
        muscle groups
      </h2>
      {most && (
        <p className="mt-2 text-base text-muted-foreground text-balance">
          <InlineNumerals>{most}</InlineNumerals>
        </p>
      )}
      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-5 py-6 @container",
          sessions.length > 0 && "[&_svg]:max-h-[min(36svh,330px)]"
        )}
      >
        <MuscleFigures
          regions={regionStates(looks)}
          label={workedWords(rows)}
          size="page"
          testIdPrefix="review-muscles"
        />
        <MuscleMapLegend
          items={[
            ...(shown.has("mid")
              ? [
                  {
                    label: "Main work",
                    style: { backgroundColor: ANATOMY_TIERS.mid },
                  },
                ]
              : []),
            ...(shown.has("low")
              ? [
                  {
                    label: "Helping",
                    style: { backgroundColor: ANATOMY_TIERS.low },
                  },
                ]
              : []),
          ]}
        />
      </div>
      {!!sessions.length && (
        <div ref={strip} className="mb-4 flex justify-center gap-2">
          {sessions.map((session) => (
            <Link
              key={session.key}
              to={session.to}
              onClick={() => haptic("light")}
              className={cn(
                "min-w-0 max-w-[40%] flex-1 rounded-xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                PRESS_CARD
              )}
            >
              <img
                alt=""
                src={session.photo}
                className="aspect-video min-h-11 w-full rounded-xl object-cover object-[50%_25%]"
                draggable={false}
              />
              <span className="mt-1 block text-sm font-semibold [overflow-wrap:anywhere]">
                {session.title}
              </span>
              {!!session.total && (
                <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  <InlineNumerals>
                    {session.sport === "run"
                      ? distanceLabel(session.total, distanceUnit)
                      : `${Math.round(liftVolumeIn(session.total, liftUnit)).toLocaleString("en-GB")} ${liftUnitLabel(liftUnit)}`}
                  </InlineNumerals>
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
      <SlideFoot>{foot}</SlideFoot>
    </div>
  );
}
