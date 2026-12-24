/**
 * The app's session names in the site's form: a number spaced from its unit
 * and a multiplication sign with room round it (DESIGN_GUIDE's units), and a
 * short name for a cell of the plan's table.
 */
import { finishTimeLabel, paceMinSec } from "@/lib/runLabels";
import type { Pace, SessionKind } from "@/website/data/types";

/** "3×2K at 10K pace" to "3 × 2K at 10K pace", "Long 10K" to "Long 10 km",
 *  "Easy 30" to "Easy 30 min", "20 Min Tempo" to "Tempo 20 min". */
export function houseRunName(appName: string): string {
  return appName
    .replace(/(\d)\s*×\s*(\d)/g, "$1 × $2")
    .replace(/(\d)(s|m|km)\b/g, "$1 $2")
    .replace(/^Long (\d+(?:\.\d+)?)K\b/, "Long $1 km")
    .replace(/^(\d+) Min Tempo\b/, "Tempo $1 min")
    .replace(
      /^(Easy|Medium-long|Progression|Fartlek) (\d+)(?! min)/,
      "$1 $2 min"
    )
    .replace(" + ", ", ")
    .replace(/ Race$/, " race")
    .replace(/ Intervals$/, "")
    .replace(/^Half Marathon/, "Half marathon");
}

/** The name with nothing but its figure: "3 × 2K", "Easy 30", "Long 10". */
export function shortRunName(name: string, kind: SessionKind): string {
  if (kind === "race") return "Race";
  const reps = /(\d+ × \d+(?:K| min| m| s)?)(?!\w)/.exec(name);
  if (reps) return /^Hills/.test(name) ? "Hills" : reps[1];
  return name
    .replace(/,.*$/, "")
    .replace(/ (?:min|km)\b.*$/, "")
    .replace(/^Medium-long/, "Easy")
    .replace(/^Progression/, "Prog.")
    .replace(/^.*?(\d+K) time trial.*$/i, "$1 test");
}

/** "Full Body A" to "Full A". */
export const shortLiftName = (name: string) => name.replace(" Body", "");

/** "6:31 to 7:20 /km", or "5:30 /km" for one pace. */
export function band([fast, slow]: Pace): string {
  const from = paceMinSec(fast, "km");
  const to = paceMinSec(slow, "km");
  return from === to ? `${from} /km` : `${from} to ${to} /km`;
}

/** "55:00", "2:01:21". */
export const clock = (seconds: number) => finishTimeLabel(seconds);
