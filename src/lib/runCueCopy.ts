/**
 * What the run coach says, as pure functions of the moment.
 *
 * The rule (owner, 23 December 2026): say the useful thing, then stop. A
 * cue is a fact ("3K. Pace 5:44."), a change of effort ("Recover."), or one
 * short instruction where it changes how the next stretch is run: the first
 * repeat, the last one, the final rest, the finish. It has no opinion on a
 * split, and a middle repeat is its number alone. Personality in every line
 * is wallpaper by the second kilometre, and it holds the runner's music
 * down while it plays.
 *
 * Every line is written for the ear and built from whole sentences, so a
 * voice can be recorded a sentence at a time: "Pace 5:44." is one clip
 * whichever split it follows. A pool holds two or three lines, turned by the
 * caller's seed (never Math.random), so a weekly session does not always
 * open the same way.
 */

import { distanceIn, type DistanceUnit } from "./distanceUnits";

function pick(pool: readonly string[], variant: number): string {
  return pool[Math.abs(variant) % pool.length];
}

/** Said as the clock starts. */
export const START_CUE = "Go.";

/* ── Splits, time and the ghost ──────────────────────────────────────── */

const trimZero = (n: number) => n.toFixed(1).replace(/\.0$/, "");

/** "3K" or "1.1 miles": a distance covered, in the listener's unit. */
function spokenDistance(amount: number, unit: DistanceUnit): string {
  const n = trimZero(amount);
  if (unit === "km") return `${n}K`;
  return `${n} ${n === "1" ? "mile" : "miles"}`;
}

/**
 * The marker just reached: "3K.", "Mile 3.", and between whole ones "500
 * metres.", "1.5K.", "Half mile.", "1.5 miles.". The word moves with the
 * unit: a voice counting kilometres over a mile figure contradicts the watch
 * on the runner's wrist.
 */
function markCue(count: number, unit: DistanceUnit): string {
  if (count === 0.5) return unit === "mi" ? "Half mile." : "500 metres.";
  if (unit === "mi" && Number.isInteger(count)) return `Mile ${count}.`;
  return `${spokenDistance(count, unit)}.`;
}

/**
 * `3K. Pace 5:44.` or `Mile 3. Pace 8:12.`
 *
 * `count` and `pace` are already in the listener's unit. "Pace" stays: a
 * bare 5:44 at the first kilometre could be the time on the clock.
 */
export function splitCue(
  count: number,
  unit: DistanceUnit,
  pace: string
): string {
  return `${markCue(count, unit)} Pace ${pace}.`;
}

/**
 * The gap to the ghost (Run32 step 2): "12 seconds ahead." Never "up" or
 * "down", which a runner can hear either way. `named` says which past run it
 * is, once, the first time the gap is spoken: "12 seconds ahead of your
 * best.", "1 minute 4 seconds behind last time.". Within ±2 s is level.
 */
export function spokenGhostGap(
  gapSec: number,
  named: "best" | "last" | null
): string {
  const who = named === "last" ? "last time" : named ? "your best" : null;
  const rounded = Math.round(gapSec);
  if (Math.abs(rounded) <= 2) return who ? `Level with ${who}.` : "Level.";
  const abs = Math.abs(rounded);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const parts: string[] = [];
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? "minute" : "minutes"}`);
  if (secs > 0) parts.push(`${secs} ${secs === 1 ? "second" : "seconds"}`);
  const side = rounded < 0 ? "ahead" : "behind";
  const of = who ? (rounded < 0 ? ` of ${who}` : ` ${who}`) : "";
  return `${parts.join(" ")} ${side}${of}.`;
}

/** `3K. 12 seconds ahead.`: the ghost's gap when splits are by time. */
export function ghostMarkCue(
  count: number,
  unit: DistanceUnit,
  gapSec: number,
  named: "best" | "last" | null
): string {
  return `${markCue(count, unit)} ${spokenGhostGap(gapSec, named)}`;
}

/** `10 minutes. 1.8K.`: every five minutes. Takes METRES and converts. */
export function timeCue(
  minutes: number,
  distanceM: number,
  unit: DistanceUnit
): string {
  return `${minutes} minutes. ${spokenDistance(distanceIn(distanceM, unit), unit)}.`;
}

/* ── Pace and effort ─────────────────────────────────────────────────────
 *
 * Three alerts at most for each stretch off pace (`useAudioCues`), so two
 * lines a direction are enough. Calm: what is off, then what to do.
 */
const BEHIND = [
  "A touch slow. Lift it slightly.",
  "Slightly behind. Build it back.",
];
const AHEAD = ["A touch fast. Ease off.", "Running hot. Hold it back."];

export function paceAlertCue(
  direction: "behind" | "ahead",
  variant: number
): string {
  return pick(direction === "behind" ? BEHIND : AHEAD, variant);
}

/** Said once when the pace comes back and holds, so a runner can tell
 *  recovering from the coach giving up. */
export const PACE_RESOLVED_CUE = "Back on pace.";

/* Run24 (12), deep dive D17: an easy or a long run going faster than
   easy. Only ever this direction: an easy run cannot be too slow. */
const EASY_CEILING = ["Faster than easy. Back off.", "Easy day. Settle back."];

export function easyCeilingCue(variant: number): string {
  return pick(EASY_CEILING, variant);
}

/* ── Milestones and the finish ───────────────────────────────────────── */

/** `plain` when something else is judging the run now, a ghost or an alert
 *  asking for less: "Hold it steady" over that is advice against advice. */
export function halfwayCue(plain: boolean): string {
  return plain ? "Halfway." : "Halfway. Hold it steady.";
}

/** The landmark is the listener's own: 500 metres, or a quarter mile. */
export function finalStretchCue(unit: DistanceUnit): string {
  return unit === "mi"
    ? "Quarter mile to go. Finish strong."
    : "500 metres to go. Finish strong.";
}

const SESSION_COMPLETE = [
  "Session complete. Strong work.",
  "Done. Solid run.",
  "All done. Nicely run.",
];

export function sessionCompleteCue(variant: number = 0): string {
  return pick(SESSION_COMPLETE, variant);
}

/* ── A session's steps ───────────────────────────────────────────────────
 *
 * The builders in `runSegments.ts` put these on the segments with their
 * labels (STRUCT-SESS-02). A repeat speaks to where it is: the first, where
 * people over-cook it, and the last, worth naming, get a line. The ones
 * between are a number. A rest is what to do now, and the final one says one
 * is left, because that changes how the last repeat is run.
 */

const WARMUP = ["Warm up easy.", "Easy warm-up. Let the legs wake up."];

export function warmupCue(variant: number): string {
  return pick(WARMUP, variant);
}

const COOLDOWN = ["Cool down. Nice and easy.", "Work done. Ease home."];

export function cooldownCue(variant: number): string {
  return pick(COOLDOWN, variant);
}

function repeatCue(
  name: string,
  rep: number,
  total: number,
  first: string,
  last: string
): string {
  if (total === 1) return `One ${name.toLowerCase()}. ${first}`;
  if (rep >= total) return last;
  const head = `${name} ${rep} of ${total}.`;
  return rep === 1 ? `${head} ${first}` : head;
}

/** `rep` is the repeat just finished. */
function restCue(line: string, rep: number, total: number): string {
  return total - rep === 1 ? `${line} One left.` : line;
}

const REP_OPENING = ["Settle in, don't over-cook it.", "Find the rhythm."];
const REP_FINAL = [
  "Last rep. Make it count.",
  "Final rep. Everything you've got.",
];

/** `Rep 1 of 5. Find the rhythm.`, `Rep 3 of 5.`, `Last rep. Make it count.` */
export function intervalRepCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  return repeatCue(
    "Rep",
    rep,
    totalReps,
    pick(REP_OPENING, variant),
    pick(REP_FINAL, variant)
  );
}

/** `Recover.`, and before the last rep `Recover. One left.` */
export function intervalRecoveryCue(rep: number, totalReps: number): string {
  return restCue("Recover.", rep, totalReps);
}

export function strideRepCue(rep: number, totalReps: number): string {
  return repeatCue(
    "Stride",
    rep,
    totalReps,
    "Quick and relaxed.",
    "Last stride. Smooth and quick."
  );
}

/** The walk between strides. */
export function walkBackCue(rep: number, totalReps: number): string {
  return restCue("Walk it back.", rep, totalReps);
}

/* Run24 (5): hill repeats and a fartlek's pick-ups, run by feel. */
export function hillRepCue(rep: number, totalReps: number): string {
  return repeatCue(
    "Hill",
    rep,
    totalReps,
    "Short steps, stay tall.",
    "Last hill. Strong to the top."
  );
}

/** The jog back down between hill repeats, and between climbs. */
export function hillDownCue(rep: number, totalReps: number): string {
  return restCue("Jog back down.", rep, totalReps);
}

/* Run26 (2): a trail plan's climbs, comfortably hard, and downhill repeats
   with a walk back up. */
export function climbCue(rep: number, totalReps: number): string {
  return repeatCue(
    "Climb",
    rep,
    totalReps,
    "Comfortably hard, short steps.",
    "Last climb. Steady to the top."
  );
}

export function downhillCue(rep: number, totalReps: number): string {
  return repeatCue(
    "Descent",
    rep,
    totalReps,
    "Quick, light steps.",
    "Last descent. Stay in control."
  );
}

/** The walk back up between downhill repeats. */
export function walkUpCue(rep: number, totalReps: number): string {
  return restCue("Walk back up.", rep, totalReps);
}

export function pickUpCue(rep: number, totalReps: number): string {
  return repeatCue(
    "Pick-up",
    rep,
    totalReps,
    "Quicker, but in control.",
    "Last pick-up. Strong to the end."
  );
}

/** The easy running between a fartlek's pick-ups. */
export function pickUpEaseCue(rep: number, totalReps: number): string {
  return restCue("Back to easy.", rep, totalReps);
}

/** A tempo's or a long run's block: `Block 1 of 3. Into marathon pace.`,
 *  `Block 2 of 3.`, `Last block. Hold it to the end.` One block alone is
 *  its opening. */
export function blockCue(
  rep: number,
  totalReps: number,
  opening: string
): string {
  if (totalReps === 1) return opening;
  return repeatCue(
    "Block",
    rep,
    totalReps,
    opening,
    "Last block. Hold it to the end."
  );
}

/** Between tempo blocks. */
export const FLOAT_CUE = "Float easy.";
/** Between a long run's race-pace blocks. */
export const BACK_TO_EASY_CUE = "Back to easy.";

/* ── Run-walk (Run20 (5)) ─────────────────────────────────────────────
 *
 * A new runner's first weeks alternate short easy runs with walks. These
 * stay a little warmer: that the running should be slow enough to talk, and
 * that the walk is part of the session and not a failure of it, are the two
 * things a beginner does not know. Each is said once. Durations are spoken
 * in full: "90 seconds", not "90s".
 */

/** "1 minute", "90 seconds", "2 and a half minutes", "20 minutes". */
export function spokenDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s} seconds`;
  if (s === 0) return m === 1 ? "1 minute" : `${m} minutes`;
  if (m === 1) return `${seconds} seconds`;
  if (s === 30) return `${m} and a half minutes`;
  return `${m} minutes ${s} seconds`;
}

/** `Walk 5 minutes to warm up. Brisk, but easy.` */
export function runWalkWarmupCue(seconds: number): string {
  return `Walk ${spokenDuration(seconds)} to warm up. Brisk, but easy.`;
}

/**
 * `Run 1 of 8. 1 minute. Easy enough to talk.`, `Run 3 of 8. 1 minute.`,
 * `Last run. 1 minute. Easy to the end.`
 *
 * A single run (the ladder's last week) is the whole point of the session.
 */
export function runWalkRunCue(
  rep: number,
  totalReps: number,
  seconds: number
): string {
  const time = spokenDuration(seconds);
  if (totalReps === 1) {
    return `Run ${time}, no breaks. Easy enough to talk.`;
  }
  if (rep >= totalReps) return `Last run. ${time}. Easy to the end.`;
  const line = `Run ${rep} of ${totalReps}. ${time}.`;
  return rep === 1 ? `${line} Easy enough to talk.` : line;
}

/**
 * `Walk 90 seconds.` The first walk says it is part of the plan, and the one
 * before the last run says so. `rep` is the run just finished.
 */
export function runWalkWalkCue(
  rep: number,
  totalReps: number,
  seconds: number
): string {
  const line = `Walk ${spokenDuration(seconds)}.`;
  if (totalReps - rep === 1) return `${line} One run left.`;
  return rep === 1 ? `${line} Walking is part of the plan.` : line;
}

/** `Running done. Walk 5 minutes to cool down.` */
export function runWalkCooldownCue(seconds: number): string {
  return `Running done. Walk ${spokenDuration(seconds)} to cool down.`;
}
