/**
 * Run coaching cue copy — the "warmer audio coaching" half of competitive
 * Tier-2 #9 and the "fix voices" pass.
 *
 * The old cues were terse and robotic ("Pick up the pace. You're falling
 * behind target.") and repeated identically every time. This module owns the
 * spoken copy as pure functions: warm, calm-brand phrasing with small
 * variation pools rotated by a caller-supplied counter (deterministic — no
 * Math.random, fully unit-testable). Everything is written for the EAR, not
 * the eye: "per kilometre" not "per K", no abbreviations the TTS engine
 * would mangle.
 */

import {
  distanceIn,
  spokenDistanceUnit,
  type DistanceUnit,
} from "./distanceUnits";

export type SplitComparison = "faster" | "slower" | "steady" | null;

function pick(pool: string[], variant: number): string {
  return pool[Math.abs(variant) % pool.length];
}

const FASTER = [
  "Quicker than the last one — nice.",
  "That split was quicker. Strong.",
  "You're building speed.",
];
const SLOWER = [
  "A touch slower that split — no drama.",
  "Bit slower — find your rhythm again.",
  "Slower split. Settle back in.",
];
const STEADY = [
  "Right on rhythm.",
  "Steady as you like.",
  "Locked in. Keep it there.",
];

/**
 * Distance-split cue: "3 kilometres. Pace 5:44 per kilometre. Locked in."
 * — or "3 miles. Pace 8:03 per mile." for an imperial listener.
 *
 * `count` is already in the listener's unit (it counts markers the caller
 * triggered on), and `pace` is already formatted in it. The unit reaches
 * here only to pick the spoken NOUN, which is the part a converted number
 * alone cannot fix: a voice saying "kilometres" over a mile figure
 * contradicts the watch on the runner's wrist.
 */
export function splitCue(
  count: number,
  unit: DistanceUnit,
  pace: string,
  comparison: SplitComparison,
  variant: number
): string {
  const noun = spokenDistanceUnit(unit, count);
  const countLabel = Number.isInteger(count)
    ? `${count} ${noun}`
    : `${count.toFixed(1)} ${spokenDistanceUnit(unit, 2)}`;
  const base = `${countLabel}. Pace ${pace} per ${spokenDistanceUnit(unit, 1)}.`;
  if (comparison === "faster") return `${base} ${pick(FASTER, variant)}`;
  if (comparison === "slower") return `${base} ${pick(SLOWER, variant)}`;
  if (comparison === "steady") return `${base} ${pick(STEADY, variant)}`;
  return base;
}

/**
 * Spoken ghost gap at each kilometre/mile (Run32 step 2), written for the
 * ear: full words ("12 seconds ahead of your best.", "1 minute 4 seconds
 * behind last time.", "Level with your best."), never abbreviations TTS
 * would mangle. Within ±2 s reads as level.
 */
export function spokenGhostGap(
  gapSec: number,
  choice: "best" | "last"
): string {
  const who = choice === "last" ? "last time" : "your best";
  const rounded = Math.round(gapSec);
  if (Math.abs(rounded) <= 2) return `Level with ${who}.`;
  const abs = Math.abs(rounded);
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  const parts: string[] = [];
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? "minute" : "minutes"}`);
  if (secs > 0) parts.push(`${secs} ${secs === 1 ? "second" : "seconds"}`);
  const amount = parts.join(" ");
  return rounded < 0
    ? `${amount} ahead of ${who}.`
    : `${amount} behind ${who}.`;
}

/** Time cue (every-5-minutes mode). Takes METRES and converts. */
export function timeCue(
  minutes: number,
  distanceM: number,
  unit: DistanceUnit
): string {
  const covered = distanceIn(distanceM, unit);
  return `${minutes} minutes in. ${covered.toFixed(1)} ${spokenDistanceUnit(unit, 2)} covered.`;
}

/**
 * These fire on a 30-second cooldown for as long as the deviation holds,
 * so a long tempo can trigger them dozens of times. Two entries each made
 * that a metronome — the same two sentences alternating for most of an
 * hour. (The other half of that problem was the caller feeding in the
 * whole-run average, so the deviation never cleared; see
 * `rollingPaceSeconds` in gps.ts.)
 */
const BEHIND = [
  "You've drifted a little behind target — lift it gently.",
  "A touch slow just now. Ease back up to pace.",
  "Slightly off target pace. Pick the effort up a fraction.",
  "A little behind. Nothing dramatic — just lift the rhythm.",
  "Pace has eased off. Bring it back when you're ready.",
  "Just under target. Lengthen the stride a touch.",
];
const AHEAD = [
  "You're ahead of target — back off a touch and save it for later.",
  "Quicker than planned. Relax the pace a little.",
  "That's faster than target. Ease off and bank the energy.",
  "Ahead of pace. Settle back — there's a way to go yet.",
  "Running hot. Take the foot off a fraction.",
  "Quicker than needed. Let the pace come back to you.",
];

/* Run24 (12), deep dive D17: an easy or a long run going faster than
   easy. Only ever this direction: an easy run cannot be too slow. */
const EASY_CEILING = [
  "Quicker than easy. Ease off: easy runs do their work at an easy pace.",
  "Back off a little. Today is an easy run.",
  "That's faster than easy. Save it for your harder days.",
  "Ease off to easy. You should be able to talk in full sentences.",
];

export function easyCeilingCue(variant: number): string {
  return pick(EASY_CEILING, variant);
}

export function paceAlertCue(
  direction: "behind" | "ahead",
  variant: number
): string {
  return direction === "behind" ? pick(BEHIND, variant) : pick(AHEAD, variant);
}

const HALFWAY = [
  "That's halfway. The hard half is behind you — hold it steady.",
  "Halfway there. Keep it smooth.",
];

export function halfwayCue(variant: number): string {
  return pick(HALFWAY, variant);
}

/**
 * The finish cue names the distance out loud, so both lines have to move
 * with the unit — "last half kilometre" is not something you can say to
 * someone whose watch is counting down a quarter mile.
 */
function finalStretchPool(unit: DistanceUnit): string[] {
  return unit === "mi"
    ? [
        "Quarter of a mile to go. Finish strong.",
        "Last quarter mile — bring it home.",
      ]
    : [
        "Five hundred metres to go. Finish strong.",
        "Last half kilometre — bring it home.",
      ];
}

export function finalStretchCue(unit: DistanceUnit, variant: number): string {
  return pick(finalStretchPool(unit), variant);
}

/* ── Session bookends ─────────────────────────────────────────────────
 *
 * The warm-up, cool-down and completion lines used to be single fixed
 * strings, spoken on EVERY structured session — the only cues left with
 * no variation at all, so a weekly interval runner opened and closed
 * every session of their life with identical sentences. Pools now, like
 * everything else here; the caller's seed decides which entry a given
 * run gets, so consecutive runs open differently.
 */

const WARMUP = [
  "Warming up. Keep it easy and conversational.",
  "Warming up. Loosen off — the work comes later.",
  "Warm up easy. Let the legs wake up on their own.",
  "Easy warm-up. Nothing to prove yet.",
  "Warming up. Slow is exactly right.",
];

export function warmupCue(variant: number): string {
  return pick(WARMUP, variant);
}

const COOLDOWN = [
  "Cooling down. Nice and easy from here.",
  "Cool down. Let the pace drain away.",
  "Cooling down. Jog light, breathe slow.",
  "That's the work done. Ease home.",
  "Cool down easy. The session is already banked.",
];

export function cooldownCue(variant: number): string {
  return pick(COOLDOWN, variant);
}

/** STRUCT-SESS-02: per-segment cue copy now lives ON the segments
 *  (runSegments.ts builders author it with the labels); only the terminal
 *  line stays here — it belongs to the session, not to any segment. */
const SESSION_COMPLETE = [
  "Session complete. Great work today.",
  "Session complete. That's the job done.",
  "Done. Solid session.",
  "Session complete. Nicely run.",
  "That's the session. Good work.",
];

export function sessionCompleteCue(variant: number = 0): string {
  return pick(SESSION_COMPLETE, variant);
}

/* ── Pace-alert resolution ────────────────────────────────────────────
 *
 * The pace alert only ever spoke when something was WRONG — a runner who
 * corrected got silence, and could not tell recovery from the app giving
 * up. One positive close-out when the pace comes back inside the band
 * (useAudioCues holds it for a settle period first, so a single good GPS
 * sample can't trigger it).
 */
const PACE_RESOLVED = [
  "Back on pace. Nice.",
  "That's it — back on target.",
  "On pace again. Hold it there.",
];

export function paceResolvedCue(variant: number): string {
  return pick(PACE_RESOLVED, variant);
}

/* ── Repeated-segment vocabulary ──────────────────────────────────────
 *
 * The builders in `runSegments.ts` still AUTHOR their cues (STRUCT-SESS-02
 * above) — these give them something to author WITH.
 *
 * Every rep of an interval session said `Rep N of 5. Push on!` and every
 * recovery said, byte for byte, `Recovery. Shake it out — nice easy jog.`
 * Across a 5×1K that is five identical exhortations and five identical
 * rest lines; across a 10-rep session, twenty. Only the number moved.
 *
 * That is the exact failure THIS MODULE was created to fix — its header
 * says the old cues "repeated identically every time" — and the segment
 * builders never adopted it. The data was even kept for the purpose:
 * runSegments' header notes `rep`/`totalReps` survive "so the cue
 * vocabulary can keep announcing", and the vocabulary then used the
 * number and nothing else.
 *
 * Position is the thing worth speaking to, because the reps are NOT
 * interchangeable to the person running them:
 *   - the first is where people over-cook it and pay for it later;
 *   - the middle is where knowing how many remain actually helps;
 *   - the last is the one worth naming, and nothing ever did.
 * So these vary by position first and rotate within it, rather than
 * rotating blindly — a random-feeling shuffle would still tell the
 * runner nothing they can use.
 *
 * Deterministic, like the rest of the module: rotation is driven by the
 * caller's index, never Math.random, so the copy is unit-testable.
 */

// None of these restate "first" — the head already says "Rep 1 of 5",
// and "Rep 1 of 5. First rep." is the kind of line that sounds fine on
// the page and silly in your ear.
const REP_OPENING = [
  "Settle into the effort — don't over-cook it.",
  "Find the effort, don't fight it.",
  "Ease in. Plenty of work still to come.",
];
/**
 * Deep enough that a whole session's middle reps get their own line.
 *
 * The first version had four entries, which on an 8×400 gave reps 3 and 7
 * the identical clause "Keep the shoulders easy." — the same defect this
 * module is fixing, at reduced scale. It survived the test because
 * `Set(cues).size === n` counts the REP NUMBER, so a repeated clause still
 * reads as a unique string. That is precisely the tautology the header
 * below warns about for the old copy; writing the warning did not stop me
 * from reproducing it one layer down.
 *
 * Nine entries covers reps 2..9 without repetition. Longer sessions do
 * cycle, which is fine and is what the tests assert — the rule is
 * "no repeat within a normal session", not "infinite vocabulary".
 */
const REP_MIDDLE = [
  "Hold the effort.",
  "Same effort as the last one.",
  "Strong and relaxed.",
  "Keep the shoulders easy.",
  "Smooth breathing, steady turnover.",
  "Settle in — this is the pace.",
  "Relax the hands and jaw.",
  "Stay tall, drive from the hips.",
  "Right where you should be.",
];
const REP_FINAL = [
  "Last one. Everything you've got left.",
  "Final rep. Empty the tank.",
  "Last one — make it count.",
];

/**
 * `Rep 3 of 5. Two to go after this. Hold the effort.`
 *
 * `rep` is 1-based. The remaining-count only appears in the middle of a
 * session: on the first it competes with the settle-in instruction, and
 * on the last "zero to go" is noise — the runner knows.
 */
export function intervalRepCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Rep ${rep} of ${totalReps}.`;
  if (rep === 1) return `${head} ${pick(REP_OPENING, variant)}`;
  if (rep >= totalReps) return `${head} ${pick(REP_FINAL, variant)}`;

  const left = totalReps - rep;
  // Stated on alternating middle reps only. Every single time turns a
  // useful fact into the wallpaper this whole change is removing.
  const remaining = rep % 2 === 0 ? ` ${left} to go after this.` : "";
  return `${head}${remaining} ${pick(REP_MIDDLE, variant)}`;
}

const RECOVERY = [
  "Recovery. Shake it out — nice easy jog.",
  "Ease down. Let the breathing come back.",
  "Recover. Loose and easy now.",
  "Jog it out. Drop the shoulders.",
];

/**
 * `Recovery. One rep to go. Loose and easy now.`
 *
 * `rep` is the rep just COMPLETED. The last recovery is named because it
 * is the one that changes how you run the next rep.
 */
export function intervalRecoveryCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const left = totalReps - rep;
  if (left === 1) return `Recovery. One rep to go — make this one count.`;
  if (left > 1 && rep % 2 === 1) {
    return `Recovery. ${left} reps left. ${pick(RECOVERY, variant)}`;
  }
  return pick(RECOVERY, variant);
}

/** Same sizing reason as REP_MIDDLE — strides come in 4-8, and four
 *  entries put the same clause on stride 1 and stride 5. */
const STRIDE = [
  "Relaxed and fast.",
  "Quick feet, easy face.",
  "Smooth and light — not a sprint.",
  "Fast but loose.",
  "Let the legs turn over.",
  "Tall and springy.",
  "Smooth, relaxed speed — no straining.",
];

/** `Stride 4 of 6. Quick feet, easy face.` */
export function strideRepCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Stride ${rep} of ${totalReps}.`;
  if (rep >= totalReps) return `${head} Last one — relaxed and quick.`;
  return `${head} ${pick(STRIDE, variant)}`;
}

/* Strides' walk-back recovery spoke one fixed sentence per stride — the
 * only within-session repeat to survive STRUCT-SESS-02, five identical
 * announcements in eight minutes on a 5-stride finisher. Pool sized past
 * the common 4-8 stride range like STRIDE above. */
const WALK_BACK = [
  "Walk it back. Full recovery.",
  "Walk back easy — take the whole rest.",
  "All the way back to easy.",
  "Walk it out. No hurry.",
  "Full recovery — stroll it.",
  "Walk back. Let the breathing settle.",
  "Easy walk back — ready for the next one.",
];

/** `Walk it back. Full recovery.` — the recovery between strides. */
export function walkBackCue(variant: number): string {
  return pick(WALK_BACK, variant);
}

/* Run24 (5): hill repeats and a fartlek's pick-ups, run by feel. Pools
 * sized past the longest session's count (10 hills), as REP_MIDDLE's are. */
const HILL = [
  "Strong up the hill, short quick steps.",
  "Drive the arms, stay tall.",
  "Lean into the hill, quick feet.",
  "Hard but in control to the top.",
  "Eyes up the hill, run tall.",
  "Short steps, strong push.",
  "Same effort as the last one.",
  "Keep the effort, let the pace go.",
  "Relax the shoulders and climb.",
];

/** `Hill 3 of 8. Drive the arms, stay tall.` */
export function hillRepCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Hill ${rep} of ${totalReps}.`;
  if (rep >= totalReps) return `${head} Last one. Strong to the top.`;
  return `${head} ${pick(HILL, variant)}`;
}

const HILL_DOWN = [
  "Jog back down. Easy and loose.",
  "Turn and jog down. Let the breathing settle.",
  "Easy jog down. Full recovery.",
  "Back down gently, ready for the next one.",
  "Walk or jog down. No hurry.",
];

/** The jog back down between hill repeats. */
export function hillDownCue(variant: number): string {
  return pick(HILL_DOWN, variant);
}

/* Run26 (2): a trail plan's climbs, comfortably hard, and downhill
 * repeats with a walk back up, by feel. Pools sized past the longest
 * session's count, as HILL's is. */
const CLIMB = [
  "Comfortably hard, a few words at a time.",
  "Short steps, steady breathing.",
  "Hike the steep bits if you need to. Same effort.",
  "Hold the effort, let the pace go.",
  "Run tall and relax the shoulders.",
  "An effort you could hold up a long climb on race day.",
  "Steady to the top.",
];

/** `Climb 2 of 4. Short steps, steady breathing.` */
export function climbCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Climb ${rep} of ${totalReps}.`;
  if (rep >= totalReps) return `${head} Last one. Steady to the top.`;
  return `${head} ${pick(CLIMB, variant)}`;
}

const DOWNHILL = [
  "Quick, light steps. Let the slope do the work.",
  "Stay tall, eyes ahead.",
  "Controlled, not braking hard.",
  "Short strides, soft landings.",
  "Easy on the breathing, busy feet.",
  "Arms out a little for balance.",
  "Relaxed and in control to the bottom.",
];

/** `Descent 3 of 6. Quick, light steps. Let the slope do the work.` */
export function downhillCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Descent ${rep} of ${totalReps}.`;
  if (rep >= totalReps) return `${head} Last one. Controlled to the bottom.`;
  return `${head} ${pick(DOWNHILL, variant)}`;
}

const WALK_UP = [
  "Walk back up. No hurry.",
  "Easy walk to the top.",
  "Walk it up and let the legs settle.",
  "Back to the top, at a walk.",
  "Walk up. Ready for the next one.",
];

/** The walk back up between downhill repeats. */
export function walkUpCue(variant: number): string {
  return pick(WALK_UP, variant);
}

const PICK_UP = [
  "Comfortably hard, by feel.",
  "Pick it up, smooth and strong.",
  "Lift the pace. No watch needed.",
  "Strong and relaxed.",
  "Quicker, but in control.",
  "A few words at a time. That’s the effort.",
  "Run by feel. Comfortably hard.",
];

/** `Pick-up 2 of 6. Pick it up, smooth and strong.` */
export function pickUpCue(
  rep: number,
  totalReps: number,
  variant: number
): string {
  const head = `Pick-up ${rep} of ${totalReps}.`;
  if (rep >= totalReps) return `${head} Last one. Strong to the end.`;
  return `${head} ${pick(PICK_UP, variant)}`;
}

const PICK_UP_EASE = [
  "Ease back to easy.",
  "Back to easy. Let it settle.",
  "Easy now until the next one.",
  "Float it. Easy running.",
  "Easy. Shake the arms out.",
];

/** The easy running between a fartlek's pick-ups. */
export function pickUpEaseCue(variant: number): string {
  return pick(PICK_UP_EASE, variant);
}

const FLOAT = [
  "Float. Easy running until the next block.",
  "Float it. Keep the legs turning over.",
  "Easy through the float — the next block comes soon.",
];

/** Between-block float on a tempo/threshold session. */
export function floatCue(variant: number): string {
  return pick(FLOAT, variant);
}

/* ── Run-walk (Run20 (5)) ─────────────────────────────────────────────
 *
 * A new runner's first weeks alternate short easy runs with walks. The
 * walk is part of the session, never a failure of it, so the walk lines
 * say so; the run lines keep the running easy. Pools are sized past the
 * longest session's count (8 runs, 7 walks) for the reason REP_MIDDLE
 * gives. Durations are spoken in full: "90 seconds", not "90s".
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

const RUN_WALK_WARMUP = [
  "Brisk, but easy.",
  "Let the legs wake up.",
  "Nice and steady to start.",
];

/** `Walk for 5 minutes to warm up. Brisk, but easy.` */
export function runWalkWarmupCue(seconds: number, variant: number): string {
  return `Walk for ${spokenDuration(seconds)} to warm up. ${pick(RUN_WALK_WARMUP, variant)}`;
}

const RUN_WALK_RUN = [
  "Easy and relaxed.",
  "Light steps, easy breathing.",
  "Slow is exactly right.",
  "Relax the shoulders.",
  "Short, easy strides.",
  "Nice and steady.",
  "Look ahead, not down.",
  "Smooth and gentle.",
];

/**
 * `Run 3 of 8. 1 minute. Light steps, easy breathing.`
 *
 * The first run says how easy, the last says it is the last, and a single
 * run (the ladder's last week) is the whole point of the session.
 */
export function runWalkRunCue(
  rep: number,
  totalReps: number,
  seconds: number,
  variant: number
): string {
  const time = spokenDuration(seconds);
  if (totalReps === 1) {
    return `Run for ${time} without a break. Easy enough to talk the whole way.`;
  }
  if (rep === 1) {
    return `Run 1 of ${totalReps}. ${time}, easy enough to talk.`;
  }
  if (rep >= totalReps) return `Last run. ${time}, easy to the end.`;
  return `Run ${rep} of ${totalReps}. ${time}. ${pick(RUN_WALK_RUN, variant)}`;
}

const RUN_WALK_WALK = [
  "Let your breathing settle.",
  "Brisk walking. Keep moving.",
  "Walking is part of the plan.",
  "Shake out the arms.",
  "Easy breaths, brisk steps.",
  "Good. Walk it off.",
  "Recover on the move.",
];

/**
 * `Walk. 90 seconds. Let your breathing settle.`
 *
 * `rep` is the run just finished; the walk before the last run says so.
 */
export function runWalkWalkCue(
  rep: number,
  totalReps: number,
  seconds: number,
  variant: number
): string {
  const time = spokenDuration(seconds);
  if (totalReps - rep === 1) return `Walk. ${time}. One more run after this.`;
  return `Walk. ${time}. ${pick(RUN_WALK_WALK, variant)}`;
}

const RUN_WALK_COOLDOWN = [
  "That's the running done.",
  "All the runs done. Nicely done.",
  "Running done for today. Good work.",
];

/** `That's the running done. Walk for 5 minutes to cool down.` */
export function runWalkCooldownCue(seconds: number, variant: number): string {
  return `${pick(RUN_WALK_COOLDOWN, variant)} Walk for ${spokenDuration(seconds)} to cool down.`;
}
