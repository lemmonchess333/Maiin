import {
  type DistanceUnit,
  distanceIn,
  paceIn,
  distanceUnitLabel,
  paceUnitLabel,
  shortDistanceIn,
  shortDistanceUnitLabel,
  elevationIn,
  elevationUnitLabel,
  METRES_PER_MILE,
} from "./distanceUnits";
import { isTreadmillRun, type RunSource } from "./runGuards";
import type { RacePaceWork } from "./racePace";
import { RACE_KM_BY_DISTANCE } from "@/features/program/runPlanTiming";
import type { RaceDistance } from "@/features/program/programTypes";
import type { RunTemplate } from "./workoutTemplates";

/**
 * Pure label helpers for run display surfaces.
 *
 * Extracted so the format contract can be tested in isolation and
 * the same labels stay consistent across Run.tsx, RunSummary,
 * ProgrammeRunSection, History, etc. Previously each consumer
 * had its own inline copy — minor format drift was inevitable.
 *
 * UNITS. Everything arriving here is METRIC — distances in metres, paces in
 * seconds per kilometre — because that is how Tropos stores them and that
 * does not change. These helpers convert at the moment of DISPLAY, per the
 * user's `preferredDistanceUnit`. `distanceUnits.ts` explains why pace
 * converts the opposite way to distance.
 *
 * The `unit` argument is REQUIRED, deliberately. An optional one defaulting
 * to `"km"` would let a call site silently stay metric for a miles user, and
 * this codebase has been bitten by that exact shape more than once — a prop
 * declared, defaulted, and passed by nobody (`initialCenter`, `belowFloor`).
 * Required means the compiler enumerates the call sites rather than me.
 */

/**
 * Format a pace value (seconds per km) as `M:SS` (no unit suffix).
 * Used by surfaces that render the unit separately ("M:SS /km" with
 * spacing, or alongside a "/km" pill, or in best-effort displays
 * where the unit is implied by context). Returns `"--:--"` for
 * missing / non-positive pace to keep the column-width stable in
 * tabular UIs.
 *
 * ROUND THE TOTAL, THEN SPLIT. Flooring the minutes while rounding the
 * seconds separately lets the two disagree: 59.6s becomes `0:60`. That was
 * unreachable while every pace was a whole number of seconds per km, and
 * miles conversion makes it reachable — 298 s/km (4:58/km, an ordinary
 * pace) is 479.58 s/mi and rendered as `7:60/mi`. Five paces between
 * 2:30/km and 15:00/km did. `finishTimeLabel` below already had the
 * correct shape; this now matches it.
 */
export function paceMinSec(paceSec: number, unit: DistanceUnit): string {
  if (!paceSec || paceSec <= 0) return "--:--";
  const total = Math.round(paceIn(paceSec, unit));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Format a pace value (seconds per km) as `M:SS /km`. Returns the
 * em-dash placeholder when pace is missing or non-positive (a
 * stationary or zero-distance leg shouldn't display "0:00/km").
 */
export function paceLabel(paceSec: number, unit: DistanceUnit): string {
  if (!paceSec || paceSec <= 0) return "—";
  return `${paceMinSec(paceSec, unit)} ${paceUnitLabel(unit)}`;
}

/**
 * Format a pace band as the coaching range Runna popularised —
 * `5:25–5:45 /km`. Bands are [fast, slow] sec/km (the runPaces contract).
 */
export function paceBandLabel(
  band: [number, number],
  unit: DistanceUnit
): string {
  return `${paceMinSec(band[0], unit)}–${paceMinSec(band[1], unit)} ${paceUnitLabel(unit)}`;
}

/**
 * One display rule for a session's personalized pace, shared by every
 * surface that shows one (command card, day sheet, run setup): the BAND
 * leads when the engine has one — a range is the honest coaching target
 * (tempo/interval singles are just the band midpoint) — with the single
 * target/work pace as the fallback (race paces have no band). Null when
 * nothing applies, so callers can omit the pill entirely.
 */
export function sessionPaceDisplay(
  paces: {
    targetPace?: number;
    workPace?: number;
    band?: [number, number];
  },
  unit: DistanceUnit
): string | null {
  if (paces.band) return paceBandLabel(paces.band, unit);
  if (paces.targetPace)
    return `${paceMinSec(paces.targetPace, unit)} ${paceUnitLabel(unit)}`;
  if (paces.workPace)
    return `${paceMinSec(paces.workPace, unit)} ${paceUnitLabel(unit)}`;
  return null;
}

/**
 * Format a race finish time (seconds) the way results are printed:
 * `m:ss` under an hour, `h:mm:ss` over (25:00 · 1:01:01). With no time to
 * show it is "--:--".
 */
export function finishTimeLabel(timeS: number): string {
  if (!Number.isFinite(timeS) || timeS <= 0) return "--:--";
  const t = Math.round(timeS);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

/**
 * Format a distance (metres) as `K.k km`, with the em-dash
 * placeholder for missing / zero / negative values.
 */
export function distanceLabel(distanceM: number, unit: DistanceUnit): string {
  if (!distanceM || distanceM <= 0) return "—";
  return `${distanceIn(distanceM, unit).toFixed(1)} ${distanceUnitLabel(unit)}`;
}

/**
 * The distance NUMBER alone, for surfaces that render the unit as a
 * separate element — a stat tile with its own label row, a hero figure
 * with the suffix in a smaller span. Pair it with `distanceUnitLabel`.
 *
 * `decimals` exists because the app genuinely uses both: one decimal for
 * glanceable summaries, two for a live run and for social cards where the
 * exact figure is the content. Zero is NOT a "no distance" sentinel here —
 * a caller rendering a bare number wants `0.00`, not an em-dash, so the
 * placeholder stays in `distanceLabel` where the unit implies a reading.
 */
export function distanceValue(
  distanceM: number,
  unit: DistanceUnit,
  decimals: 1 | 2 = 1
): string {
  const v = distanceIn(distanceM, unit);
  return (Number.isFinite(v) ? v : 0).toFixed(decimals);
}

/**
 * A near distance, in the unit that stays readable at that scale: metres
 * for a metric reader, feet for an imperial one, switching to the large
 * unit at a kilometre / a mile.
 *
 * The live-run chips need this. "0.02 mi to go" is not a usable number, and
 * the pre-existing metric code had already made the same judgement by
 * dropping to metres under 1 km — this only gives the imperial reader the
 * equivalent, rather than metres.
 *
 * `suffix` is the trailing phrase ("to go", "to start"); pass "" for the
 * bare figure. Rounding is to 10 of whatever the small unit is, matching
 * what the metric version already did — GPS is not accurate enough to
 * justify a finer figure while moving. A saved total can use a single
 * metre or foot so the last few steps to a goal never read as zero.
 */
export function nearDistanceLabel(
  distanceM: number,
  unit: DistanceUnit,
  suffix = "",
  step: 1 | 10 = 10
): string {
  const tail = suffix ? ` ${suffix}` : "";
  const threshold = unit === "mi" ? METRES_PER_MILE : 1000;
  if (distanceM < threshold) {
    const v = Math.max(
      step === 1 && distanceM > 0 ? 1 : 0,
      Math.round(shortDistanceIn(distanceM, unit) / step) * step
    );
    return `${v} ${shortDistanceUnitLabel(unit)}${tail}`;
  }
  return `${distanceValue(distanceM, unit, 1)} ${distanceUnitLabel(unit)}${tail}`;
}

/**
 * `K.kk km` — the two-decimal form, for the live run screen and the social
 * cards. Same em-dash guard as `distanceLabel`.
 */
export function distanceLabel2(distanceM: number, unit: DistanceUnit): string {
  if (!distanceM || distanceM <= 0) return "—";
  return `${distanceValue(distanceM, unit, 2)} ${distanceUnitLabel(unit)}`;
}

/** Extra precision just below an award. Truncate the final fraction if
 *  even two places would display a target that has not been reached. */
export function distanceBelowGoalLabel(
  distanceM: number,
  goalM: number,
  unit: DistanceUnit
): string {
  const shown = distanceLabel2(distanceM, unit);
  if (distanceM >= goalM || shown !== distanceLabel2(goalM, unit)) return shown;
  const truncated = Math.floor(distanceIn(distanceM, unit) * 1000) / 1000;
  return `${truncated.toFixed(3)} ${distanceUnitLabel(unit)}`;
}

/** Each long run's name: its rung, in kilometres ("Long 6K"). */
const LONG_RUN_NAME = /\bLong (\d+(?:\.\d+)?)K\b/g;

/**
 * A run's name in the reader's unit. The long runs are named by their
 * distance in kilometres, one rung a name ("Long 6K" … "Long 30K"), and a
 * reader in miles read "Long 6K" on Train's week, Home's card and the run
 * screens beside every other distance in miles. Each "Long NK" in `text`
 * becomes the same distance in miles ("Long 3.7 mi"), so a name with more
 * around it ("Long 12K with race pace", "Lower and Long 6K") converts too.
 * Intervals ("4×1K Intervals") and races ("5K Race") keep their names: a
 * 1K repeat and a 5K race are called that in miles as well.
 */
export function runTemplateName(text: string, unit: DistanceUnit): string {
  if (unit !== "mi") return text;
  return text.replace(
    LONG_RUN_NAME,
    (_long, km: string) =>
      `Long ${distanceValue(Number(km) * 1000, unit)} ${distanceUnitLabel(unit)}`
  );
}

/**
 * A long run's distance in the reader's unit, as its name gives it: whole
 * kilometres for a rung ("12 km"), a mile to one place ("7.5 mi"). For
 * sentences about a plan's long run (Run24 (3)), where "Long 12K" is a
 * session's name and not a distance.
 */
export function longRunDistanceLabel(km: number, unit: DistanceUnit): string {
  if (unit !== "mi")
    return `${Number.isInteger(km) ? km : km.toFixed(1)} ${distanceUnitLabel(unit)}`;
  return `${distanceValue(km * 1000, unit)} ${distanceUnitLabel(unit)}`;
}

/**
 * A planned run's name (Run21 (2)): the template's, and a run with work at
 * the goal race pace says so: a tempo run at it is "20 Min Tempo at race
 * pace". A long run with race-pace blocks is named for them by its
 * template ("Long 20K with marathon pace"); since Eng1 call 12 no plain
 * long run finishes at race pace. The race pace is `racePaceWorkFor`'s,
 * the launch's own gate.
 */
export function runSessionName(
  template: Pick<RunTemplate, "name"> | null | undefined,
  racePace: RacePaceWork | null | undefined,
  /** The reader's unit: a long run is named in it (`runTemplateName`). */
  unit: DistanceUnit,
  fallback = "Run"
): string {
  if (!template) return fallback;
  const name = runTemplateName(template.name, unit);
  if (racePace?.kind === "tempo") return `${name} at race pace`;
  return name;
}

/**
 * A stored-KILOMETRE quantity, in the reader's unit — shoe mileage and the
 * weekly aggregates, which are the two places this app keeps kilometres
 * rather than metres.
 *
 * A thin wrapper over `distanceIn` that exists to stop `× 1000` appearing
 * at half a dozen call sites, where a missing one is a silent 1000×
 * error that still renders as a plausible number.
 *
 * `decimals` because the two callers want different precision, and for a
 * while only one of them was here. Shoe mileage is a wear estimate, so it
 * rounds to whole units and that stays the default. A week's distance is
 * a figure the runner recognises — 5.0 km, not 5 km — so the aggregate
 * surfaces pass 1. They were printing a bare `km` instead, which is the
 * reason this docstring named a caller it did not have.
 */
export function storedKmLabel(
  km: number,
  unit: DistanceUnit,
  withUnit = true,
  decimals: 0 | 1 = 0
): string {
  const converted = distanceIn((km || 0) * 1000, unit);
  const v =
    decimals === 1 ? converted.toFixed(1) : String(Math.round(converted));
  return withUnit ? `${v} ${distanceUnitLabel(unit)}` : v;
}

/**
 * A climb, rounded to a whole unit — `120 m` / `394 ft`.
 *
 * Rounds AFTER converting, so a metric reader still sees the stored whole
 * metres and an imperial one gets whole feet rather than a converted
 * decimal. Zero renders as `0`, not a placeholder: a flat run has genuinely
 * zero climb, which is information rather than a missing value.
 */
export function elevationLabel(
  metres: number,
  unit: DistanceUnit,
  withUnit = true
): string {
  const v = Math.round(elevationIn(metres, unit));
  /* SPACED, like `distanceLabel` two functions up and like the docstring
     above has always said. It rendered `120m`, so a run detail showed
     `30m` for the climb directly beneath `30:00` for the time — an
     unspaced metre abbreviation sitting under a duration, where it reads
     as minutes.
     `unitTreatment`'s ratchet covers kg and km only; its header records
     that bare metres were fixed but deliberately not ratcheted, because
     `/\dm\b/` cannot tell a climb from a duration or an id. So this one
     is held by the convention test beside it instead. */
  /* Grouped like every other count: a mountain marathon climbs 2,845 m,
     and "2845" is one glance slower to read. */
  const n = v.toLocaleString();
  return withUnit ? `${n} ${elevationUnitLabel(unit)}` : n;
}

/**
 * Why a run with no splits has none: no route to cut, not one whole lap in
 * the unit the laps are cut in, or a route with no split data.
 * `splitsForDisplay` says which unit that is.
 */
export function noSplitsReason(
  hasRoute: boolean,
  distanceM: number,
  lapUnit: DistanceUnit
): string {
  if (!hasRoute) return "No GPS route";
  const lapM = lapUnit === "mi" ? METRES_PER_MILE : 1000;
  if (distanceM < lapM) return lapUnit === "mi" ? "Under a mile" : "Under 1 km";
  return "No splits for this run";
}

/** A finished run as the day's card names it: "7.9 km run", or "Run" for a
 *  treadmill run saved with no distance. */
export function finishedRunName(distanceM: number, unit: DistanceUnit): string {
  const distance = distanceValue(distanceM, unit).replace(/\.0$/, "");
  return distance === "0"
    ? "Run"
    : `${distance} ${distanceUnitLabel(unit)} run`;
}

/** A race's length in the reader's unit, as its distance choice gives it:
 *  "10 km", "42.2 km", or "26.2 mi". */
export function raceLengthLabel(
  distance: RaceDistance,
  unit: DistanceUnit
): string {
  const length = distanceIn(RACE_KM_BY_DISTANCE[distance] * 1000, unit);
  return `${Number(length.toFixed(1))} ${distanceUnitLabel(unit)}`;
}

/**
 * Format the raceGoal.distance enum (`'5k'` / `'10k'` / `'half'`
 * / `'marathon'`, and the ultras) as a presentable label for the race-prep
 * context strip + race-progress card.
 *
 * Falls through to UPPERCASE for unknown values so a future
 * distance addition shows up legibly until this map is updated.
 */
export function formatRaceDistance(distance: string | undefined): string {
  if (!distance) return "";
  if (distance === "5k") return "5K";
  if (distance === "10k") return "10K";
  if (distance === "half") return "Half Marathon";
  if (distance === "marathon") return "Marathon";
  // Run26 (2): the ultras, as `raceDistanceLabel` names them.
  if (distance === "50k") return "50K";
  if (distance === "50mi") return "50 Miles";
  if (distance === "100k") return "100K";
  return distance.toUpperCase();
}

const RUN_TYPE_TITLES: Record<string, string> = {
  freerun: "Free run",
  easy: "Easy run",
  tempo: "Tempo run",
  intervals: "Intervals",
  long: "Long run",
  // The other spelling of a long run in use (`paceVerdict` reads both).
  longrun: "Long run",
  guided: "Guided run",
  race: "Race",
  /* The type a treadmill run was saved under before Pgm8 made the
     treadmill a place (`runTitle` names a newer one). */
  treadmill: "Treadmill",
  /* 'manual' = "Track without GPS" path. Outdoor user, GPS never
     locked. Distinguished from treadmill so the detail header reads
     honestly. */
  manual: "Manual run",
};

/**
 * A run type's title. A run saves `long` (`ActivityType`); a table keyed
 * only by `longrun` titled every long run "Run", which Analytics' best
 * efforts now link straight to. A saved run is titled by `runTitle`,
 * which names the treadmill too.
 */
export function runTypeTitle(activityType: string | undefined): string {
  return (activityType && RUN_TYPE_TITLES[activityType]) ?? "Run";
}

const TREADMILL_TITLE = "Treadmill";

/**
 * A saved run's title on its own page: its type's, and the treadmill when
 * it was on one, so a treadmill run never reads as an outdoor run. Since
 * Pgm8 a treadmill run keeps its session's type ("Long run · Treadmill");
 * one with no session of its own, a free run, is "Treadmill", the title
 * every treadmill run had before, and so is a run saved then.
 */
export function runTitle(run: RunSource): string {
  const title = runTypeTitle(run.activityType ?? undefined);
  if (!isTreadmillRun(run)) return title;
  const ownSession =
    run.activityType !== "freerun" &&
    title !== "Run" &&
    title !== TREADMILL_TITLE;
  return ownSession ? `${title} · ${TREADMILL_TITLE}` : TREADMILL_TITLE;
}
