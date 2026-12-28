/**
 * The units, seen on a workout: a run's distance and pace and a lift's
 * load, in whatever is picked below them (owner, 26 December 2026,
 * DESIGN_DECISIONS §14ba). It took the place of a line of small print under
 * each switch: "Runs, splits, elevation and spoken cues" said what would
 * change, this shows it.
 *
 * The figures come out of the app's own formatters, so the example cannot
 * promise a rounding the app does not do. They are the same for everyone
 * and never the person's: a page about body weight that opened on their
 * body weight would tell it to whoever is looking over their shoulder, and
 * undo Hide weight number.
 *
 * As a unit changes its figures roll to the new ones and the unit lights in
 * its sport's colour for a moment, so it is seen which of the three moved.
 * Under Reduce Motion they are simply the new ones.
 */
import { useState } from "react";
import { cardClasses } from "@/components/ui/cardClasses";
import { RollingNumber } from "@/components/ui/RollingNumber";
import {
  distanceIn,
  distanceUnitLabel,
  paceIn,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { liftUnitLabel, loadIn, type LiftUnit } from "@/lib/liftLoad";
import { paceMinSec } from "@/lib/runLabels";
import { cn } from "@/lib/utils";

/** 5 km in 25 minutes, and a 60 kg bar. */
const RUN_M = 5000;
const PACE_SEC_PER_KM = 300;
const LOAD_KG = 60;

function Figure({
  name,
  sport,
  value,
  text,
  unit,
}: {
  name: string;
  sport: "running" | "lifting";
  value: number;
  text: string;
  unit: string;
}) {
  /* Lit only by a change: the page opens with every unit at rest. */
  const [opened] = useState(unit);
  const [moved, setMoved] = useState(false);
  if (!moved && unit !== opened) setMoved(true);
  return (
    <div className="min-w-max flex-1">
      <p
        className={cn(
          "text-xs font-medium",
          sport === "running" ? "text-running-strong" : "text-lifting-strong"
        )}
      >
        {name}
      </p>
      <p className="mt-1 flex items-baseline gap-1 font-figure text-h2 font-extrabold tabular-nums">
        {/* One box: loose in this row, each digit would take the row's gap. */}
        <span>
          <RollingNumber value={value} formatted={text} />
        </span>
        <span
          key={unit}
          className={cn(
            "font-sans text-sm font-semibold text-muted-foreground",
            moved && (sport === "running" ? "unit-lit-run" : "unit-lit-lift")
          )}
        >
          {unit}
        </span>
      </p>
    </div>
  );
}

export default function UnitsExample({
  distance,
  load,
}: {
  distance: DistanceUnit;
  load: LiftUnit;
}) {
  const km = distanceIn(RUN_M, distance);
  const distanceText = km.toFixed(2);
  const paceText = paceMinSec(PACE_SEC_PER_KM, distance);
  const loadText = String(loadIn(LOAD_KG, load));
  return (
    <section
      aria-labelledby="units-example"
      className={cardClasses({
        tone: "flat",
        className: "relative -mt-2 overflow-hidden",
      })}
    >
      <span aria-hidden="true" className="card-light absolute inset-0" />
      <h2 id="units-example" className="relative text-sm font-semibold">
        Example workout
      </h2>
      <div
        aria-hidden="true"
        className="relative mt-3 flex flex-wrap gap-x-4 gap-y-3"
      >
        <Figure
          name="Distance"
          sport="running"
          value={km}
          text={distanceText}
          unit={distanceUnitLabel(distance)}
        />
        <Figure
          name="Pace"
          sport="running"
          value={paceIn(PACE_SEC_PER_KM, distance)}
          text={paceText}
          unit={paceUnitLabel(distance)}
        />
        <Figure
          name="Load"
          sport="lifting"
          value={loadIn(LOAD_KG, load)}
          text={loadText}
          unit={liftUnitLabel(load)}
        />
      </div>
      {/* The three as one sentence, said again when any of them changes. */}
      <p role="status" className="sr-only">
        {`${distanceText} ${distanceUnitLabel(distance)} at ${paceText} ${paceUnitLabel(distance)}, and ${loadText} ${liftUnitLabel(load)}`}
      </p>
    </section>
  );
}
