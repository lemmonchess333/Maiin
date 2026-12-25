/**
 * Injury-aware exercise substitution table.
 *
 * Keyed by original exerciseId. Each entry is an ordered list of
 * substitutes with the injuries they're genuinely safe for. The filter
 * in `applyInjuryFilters` iterates these in order and returns the first
 * substitute whose `safeFor` covers ALL the user's contraindicated
 * injuries — so a user with knee + lower_back both doesn't get
 * swapped into an exercise that fixes one injury while still
 * aggravating the other.
 *
 * RESEARCH BASIS:
 *
 *   Lower back — "spare the spine" framework (Stu McGill). Primary
 *   goal: eliminate axial loading under hip hinge. Key moves: trap
 *   bar deadlift (more upright, reduced erector activity), hip thrust
 *   (load glutes/hamstrings with spine supported), cable pull-through
 *   (lighter hinge), chest-supported rows (remove bent-over position).
 *   Confirmed via Physio Network / The Barbell Physio consensus.
 *
 *   Knee — unilateral > bilateral (Mike Boyle). Key moves: hip thrust,
 *   step-up, Bulgarian split squat, and a squat to a bench (a shorter
 *   range). The two studies found on the split squat disagree: kneecap
 *   force 4.7 times body weight against a full squat's 4.5, a 60-degree
 *   squat's 2.5 and a low step-up's 1.7, unloaded (Song 2023, doi
 *   10.1177/03635465231175160); less knee bend than a squat, loaded, in 20
 *   trained men (Mackey and Riemann 2021, doi 10.70252/ciyt8956). So it
 *   stays first for a lifter at its level, no copy says it spares a knee,
 *   and a beginner gets the goblet squat to a bench (`isAtLevel` below).
 *
 *   Shoulder — angled pressing + neutral grip (Eric Cressey). Primary
 *   goal: avoid impingement arc in pressing. Key moves: landmine press
 *   (angled path eliminates impingement arc), floor press (limits
 *   bottom-of-press stretch), neutral-grip DB variants, chest-supported
 *   horizontal pulling. BarBend / Sole Treadmills / modernsportspt
 *   consensus.
 *
 *   Wrist — remove end-range extension + heavy barbell grip (PT consensus,
 *   e.g. Barbell Medicine wrist-pain guides). Primary goal: swap loaded
 *   wrist extension (barbell bench, heavy OHP, BB curls, front squat
 *   rack, bodyweight push-ups) for neutral-grip DB or machine variants
 *   where the wrist stays aligned with the forearm. Machine work is
 *   wrist-friendlier than dumbbell, which is wrist-friendlier than
 *   barbell — and cable tricep ropes are wrist-neutral.
 *
 *   Elbow — reduce loaded end-range flexion/extension + heavy supinated
 *   grip (tennis/golfer's-elbow rehab guidelines, e.g. Mike Reinold,
 *   Barbell Medicine). Primary goal: swap heavy BB curls, chin-ups,
 *   dips, close-grip bench, and skull crushers for hammer / cable
 *   variants, machine presses with limited ROM, and horizontal pulling
 *   with neutral grip. Cable work provides smoother load than free
 *   weights through the elbow's painful arcs.
 *
 * SCOPE NOTE:
 *
 *   `alternatives: []` on a template exercise (or this table coming up
 *   empty for a given id+injury) means no safe substitute exists for
 *   the user's combination — the filter will keep the exercise with
 *   a user-visible warning note rather than silently swap to another
 *   contraindicated movement. That's the fix for the pre-W1a bug
 *   where e.g. `Barbell Squat (contra: knee) → Leg Press (ALSO
 *   contra: knee)`.
 */

import type { Experience } from "./programTypes";

export type InjuryCategory =
  "knee" | "shoulder" | "lower_back" | "wrist" | "elbow";

export interface SafeSubstitute {
  /** Exercise id from `src/lib/exercises.ts`. Must resolve to a real entry.
   *  Its name is the catalogue's, read where the swap is written (11b): a
   *  copy here had drifted on seven lifts, and records are kept by name,
   *  so one lift kept two (engine audit, 30 November 2026, S5). */
  id: string;
  /** Which injury keywords this substitute is genuinely safe for. */
  safeFor: readonly InjuryCategory[];
  /** Why this lift is here, for whoever edits the table. Never shown: the
   *  lift's note says what it stands in for and which area it's for, and
   *  makes no claim about what a lift does to a joint. */
  rationale: string;
}

/**
 * Helper for building table entries with less syntactic noise.
 */
function sub(
  id: string,
  safeFor: InjuryCategory[],
  rationale: string
): SafeSubstitute {
  return { id, safeFor, rationale };
}

/**
 * The lifts each injury's promise names, and so the lifts a plan swaps for
 * someone with it (Lift4 (11)). The promises are the injury options' copy:
 *
 *   lower_back  "Avoids heavy loads on your spine": the deadlifts, the
 *               bent-over barbell rows, the barbell squats and the standing
 *               barbell press, and the core lifts that bend the spine under
 *               load (crunches, the cable crunch, the decline sit-up, the
 *               hanging leg raise; training deep dive, 11 November 2026).
 *               Neither the rack pull nor the kettlebell swing is a
 *               substitute: one is the deadlift from the knee at more weight,
 *               the other a fast hinge.
 *   knee        "Adjusts squat and lunge variations": the barbell and
 *               machine squats, the lunges and the leg extension. The goblet
 *               squat, on its own or to a bench, the Bulgarian split squat
 *               and the step-up are the adjusted variations, so they stay.
 *   shoulder    "Adjusts pressing movements": overhead pressing, the
 *               barbell bench presses, dips, the upright row and pull-ups.
 *   elbow       "Swaps heavy curls and dips for cable work": the supinated
 *               curls, chin-ups and pull-ups, dips, and the triceps work
 *               that loads the elbow at its end range.
 *   wrist       "Picks neutral-grip and machine variants": the barbell
 *               presses and curls, the front squat's rack, push-ups with
 *               their easier steps, and skull crushers.
 *
 * Every lift named here has a substitute for each of its injuries in
 * `INJURY_SUBSTITUTIONS`, and no substitute is named here for an injury it
 * is chosen for, so a swap holds on the next save
 * (`injurySubstitutions.test.ts`).
 */
export const CONTRAINDICATED: Readonly<
  Record<string, readonly InjuryCategory[]>
> = {
  deadlift: ["lower_back"],
  "sumo-deadlift": ["lower_back"],
  "romanian-deadlift": ["lower_back"],
  "db-rdl": ["lower_back"],
  "superman-hold": ["lower_back"],
  // Trunk flexion, repeated and loaded: the spine bends under load, which
  // the header's framework (McGill) is built to avoid.
  crunches: ["lower_back"],
  "cable-crunch": ["lower_back"],
  "decline-sit-up": ["lower_back"],
  "leg-raise": ["lower_back"],
  "barbell-row": ["lower_back"],
  "pendlay-row": ["lower_back"],
  "t-bar-row": ["lower_back"],
  "meadows-row": ["lower_back"],
  squat: ["lower_back", "knee"],
  "front-squat": ["lower_back", "knee", "wrist"],
  "zercher-squat": ["lower_back", "knee"],
  "overhead-press": ["lower_back", "shoulder", "wrist"],
  "hack-squat": ["knee"],
  "leg-press": ["knee"],
  "smith-machine-squat": ["knee"],
  "pistol-squat": ["knee"],
  "sissy-squat": ["knee"],
  "leg-extension": ["knee"],
  lunges: ["knee"],
  "walking-dumbbell-lunges": ["knee"],
  "bodyweight-lunge": ["knee"],
  "db-shoulder-press": ["shoulder"],
  "arnold-press": ["shoulder"],
  "smith-shoulder-press": ["shoulder"],
  "pike-push-up": ["shoulder", "wrist"],
  "handstand-push-ups": ["shoulder"],
  "bench-press": ["shoulder", "wrist"],
  "incline-bench": ["shoulder", "wrist"],
  "decline-bench": ["shoulder", "wrist"],
  "close-grip-bench": ["shoulder", "elbow", "wrist"],
  dips: ["shoulder", "elbow", "wrist"],
  "tricep-dips": ["shoulder", "elbow", "wrist"],
  "weighted-chest-dip": ["shoulder", "elbow", "wrist"],
  "barbell-upright-row": ["shoulder"],
  "pull-ups": ["shoulder", "elbow"],
  "band-assisted-pull-up": ["shoulder", "elbow"],
  "pull-up-negative": ["shoulder", "elbow"],
  "chin-ups": ["elbow"],
  "barbell-curl": ["elbow", "wrist"],
  "db-curl": ["elbow"],
  "skull-crushers": ["elbow", "wrist"],
  "overhead-extension": ["elbow"],
  "wall-push-up": ["wrist"],
  "incline-push-up": ["wrist"],
  "knee-push-up": ["wrist"],
  "push-ups": ["wrist"],
  "diamond-push-ups": ["elbow", "wrist"],
};

/**
 * How much of the mapped load a lift swapped in for an injury starts at
 * (training deep dive, D2): a trap bar deadlift chosen for a sore back
 * started at the deadlift's full weight. The lift then climbs from the
 * person's own sessions, as any lift does.
 */
export const INJURY_SWAP_LOAD_SHARE = 0.7;

/** Whether a lift holds its place for an injury: the lift it replaced
 *  (`swappedFrom`) is one the person's injuries rule out. */
export function heldForInjury(
  ex: { swappedFrom?: { exerciseId: string } },
  injuries: readonly string[]
): boolean {
  return (
    ex.swappedFrom !== undefined &&
    contraindicatedFor(ex.swappedFrom.exerciseId, injuries).length > 0
  );
}

/** Each area as the app says it: "your knee", "your lower back". */
const AREA_WORDS: Readonly<Record<InjuryCategory, string>> = {
  lower_back: "lower back",
  knee: "knee",
  shoulder: "shoulder",
  wrist: "wrist",
  elbow: "elbow",
};

/** Why a lift is in the plan, when a sore area ruled its slot's own lift out:
 *  "In place of Barbell Squat, for your knee." */
export const injurySwapNote = (
  originalName: string,
  areas: readonly InjuryCategory[]
): string => `In place of ${originalName}, for your ${areaList(areas)}.`;

export const isInjurySwapNote = (note: string | undefined): boolean =>
  /^In place of .+, for your .+\.$/.test(note ?? "");

/** Areas in a sentence: "knee", "shoulder and wrist". */
export function areaList(areas: readonly InjuryCategory[]): string {
  const words = areas.map((area) => AREA_WORDS[area]);
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * Whether a squat's substitute suits a lifter's level (H1). The Bulgarian
 * split squat is first on the list, and it takes balance: every beginner
 * with a sore knee opened leg day on one (10,800 plans of 10,800, December
 * 2026). A beginner takes the goblet squat to a bench instead, and a lifter
 * past that goes past it. Every other substitute suits everyone. The other
 * one is never handed over, even with nothing else left on the day: a sore
 * knee and back at home, whose second squat had the first one's place taken,
 * got it, and more leg work than with no limits. That slot goes, or takes
 * the nearest lift (`standInForMissingKit`).
 */
export function suitsLevel(
  exerciseId: string,
  experience: Experience
): boolean {
  if (exerciseId === "bulgarian-split") return experience !== "beginner";
  if (exerciseId === "goblet-box-squat") return experience === "beginner";
  return true;
}

/** The two squats a level chooses between (`suitsLevel`). */
export const LEVEL_SQUATS: readonly string[] = [
  "bulgarian-split",
  "goblet-box-squat",
];

/** The injuries, of `injuries`, a lift is contraindicated for. */
export function contraindicatedFor(
  exerciseId: string,
  injuries: readonly string[]
): InjuryCategory[] {
  const contras = CONTRAINDICATED[exerciseId] ?? [];
  return contras.filter((c) => injuries.includes(c));
}

export const INJURY_SUBSTITUTIONS: Record<string, readonly SafeSubstitute[]> = {
  // ═══════════════════════════════════════════════════════════════════════
  // LOWER BACK — axial-loaded hinge patterns that need substitutes
  // ═══════════════════════════════════════════════════════════════════════

  deadlift: [
    sub(
      "trap-bar-deadlift",
      ["lower_back"],
      "More upright torso reduces erector-spinae activation"
    ),
    sub(
      "hip-thrust",
      ["lower_back", "knee"],
      "Spine supported against bench, loads posterior chain"
    ),
    sub(
      "glute-ham-raise",
      ["lower_back"],
      "Hamstring-focused with minimal spinal load"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "romanian-deadlift": [
    sub(
      "hip-thrust",
      ["lower_back", "knee"],
      "Targets same posterior chain without hinging under load"
    ),
    sub(
      "glute-ham-raise",
      ["lower_back"],
      "Isolated posterior chain, minimal lumbar demand"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "sumo-deadlift": [
    sub(
      "trap-bar-deadlift",
      ["lower_back"],
      "More upright torso reduces erector-spinae activation"
    ),
    sub("hip-thrust", ["lower_back"], "Spine supported, loads posterior chain"),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "barbell-row": [
    sub(
      "chest-supported-db-row",
      ["lower_back", "knee"],
      "Bench supports the torso, so no load on the lower back"
    ),
    sub(
      "seated-row",
      ["lower_back", "shoulder"],
      "Seated position, fixed torso angle"
    ),
  ],

  "pendlay-row": [
    sub(
      "chest-supported-db-row",
      ["lower_back"],
      "Bench supports torso, eliminates hinge"
    ),
    sub(
      "seated-row",
      ["lower_back", "shoulder"],
      "Fixed seated position, no bent-over work"
    ),
  ],

  "meadows-row": [
    sub(
      "chest-supported-db-row",
      ["lower_back"],
      "Removes the asymmetric bent-over load"
    ),
    sub(
      "seated-row",
      ["lower_back"],
      "Seated position preserves row pattern safely"
    ),
  ],

  "t-bar-row": [
    sub(
      "chest-supported-db-row",
      ["lower_back"],
      "Removes free-standing torso load"
    ),
    sub(
      "seated-row",
      ["lower_back"],
      "Seated alternative keeps the pulling pattern"
    ),
  ],

  // Bent-over rows share the same hinge issue as deadlifts
  "db-row": [
    sub(
      "chest-supported-db-row",
      ["lower_back"],
      "Bench supports torso, same muscle targets"
    ),
    sub("seated-row", ["lower_back"], "Seated row pattern, no hinging"),
  ],

  // Dumbbell RDL — same hinge issue, separate id so the table has a
  // first-class entry rather than deferring to the barbell RDL row.
  "db-rdl": [
    sub(
      "hip-thrust",
      ["lower_back", "knee"],
      "Glute-hamstring focus with spine supported"
    ),
    sub(
      "glute-ham-raise",
      ["lower_back"],
      "Hamstring isolation, minimal lumbar demand"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  // Superman Hold — loaded lumbar extension, not appropriate for
  // lower-back users. Substitute with a supported posterior-chain
  // alternative or a core stabiliser that doesn't require spinal
  // extension.
  "superman-hold": [
    sub(
      "dead-bug",
      ["lower_back"],
      "Neutral-spine core stability, zero extension load"
    ),
    sub(
      "plank",
      ["lower_back"],
      "Isometric anti-extension, keeps the spine neutral"
    ),
    sub(
      "hip-thrust",
      ["lower_back", "knee"],
      "Glute focus without spinal extension"
    ),
  ],

  // Crunches, the cable crunch, the decline sit-up and the hanging leg
  // raise flex the spine under load, many times a set. The core work that
  // holds the spine still instead: the dead bug and the Pallof press, with
  // the planks for a day that has those already. The dead bug comes first
  // because it is counted in reps, as the lifts it replaces are.
  crunches: [
    sub(
      "dead-bug",
      ["lower_back", "knee", "shoulder", "wrist", "elbow"],
      "Trains the abs while the spine stays still"
    ),
    sub(
      "pallof-press",
      ["lower_back", "knee"],
      "Resists rotation with the spine held still"
    ),
    sub(
      "side-plank",
      ["lower_back", "knee"],
      "A held side bridge, no bending of the spine"
    ),
    sub(
      "plank",
      ["lower_back", "knee"],
      "A held brace, no bending of the spine"
    ),
  ],

  "cable-crunch": [
    sub(
      "pallof-press",
      ["lower_back", "knee"],
      "The same cable, resisting rotation with the spine held still"
    ),
    sub(
      "dead-bug",
      ["lower_back", "knee", "shoulder", "wrist", "elbow"],
      "Trains the abs while the spine stays still"
    ),
    sub(
      "plank",
      ["lower_back", "knee"],
      "A held brace, no bending of the spine"
    ),
  ],

  "decline-sit-up": [
    sub(
      "dead-bug",
      ["lower_back", "knee", "shoulder", "wrist", "elbow"],
      "Trains the abs while the spine stays still"
    ),
    sub(
      "pallof-press",
      ["lower_back", "knee"],
      "Resists rotation with the spine held still"
    ),
    sub(
      "plank",
      ["lower_back", "knee"],
      "A held brace, no bending of the spine"
    ),
  ],

  "leg-raise": [
    sub(
      "dead-bug",
      ["lower_back", "knee", "shoulder", "wrist", "elbow"],
      "Lowers the legs with the lower back held down"
    ),
    sub(
      "pallof-press",
      ["lower_back", "knee"],
      "Resists rotation with the spine held still"
    ),
    sub(
      "plank",
      ["lower_back", "knee"],
      "A held brace, no bending of the spine"
    ),
  ],

  // ═══════════════════════════════════════════════════════════════════════
  // KNEE — bilateral compression patterns that need substitutes
  // ═══════════════════════════════════════════════════════════════════════

  squat: [
    sub(
      "bulgarian-split",
      ["knee", "lower_back"],
      "Unilateral loading, less compressive shear at the knee"
    ),
    sub(
      "goblet-box-squat",
      ["knee", "lower_back"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "hip-thrust",
      ["knee", "lower_back"],
      "Glute-focused, off-loads the knee joint entirely"
    ),
    sub(
      "goblet-squat",
      ["knee"],
      "Lighter load, allows ROM control to pain-free depth"
    ),
    sub(
      "barbell-step-ups",
      ["knee"],
      "Controlled unilateral, start low height"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "hack-squat": [
    sub(
      "bulgarian-split",
      ["knee"],
      "Unilateral loading, less knee compression"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub("hip-thrust", ["knee"], "Off-loads the knee joint entirely"),
    sub("barbell-step-ups", ["knee"], "Controlled unilateral alternative"),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "leg-press": [
    sub(
      "bulgarian-split",
      ["knee"],
      "One leg at a time, easier on the knee than the leg press"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "hip-thrust",
      ["knee", "lower_back"],
      "Glute-focused, off-loads the knee"
    ),
    sub(
      "barbell-step-ups",
      ["knee"],
      "Unilateral, start low, minimal knee shear"
    ),
    sub(
      "seated-leg-curl",
      ["knee"],
      "Hamstring work sitting down, at a weight anyone can start from"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  "smith-machine-squat": [
    sub("hip-thrust", ["knee"], "Off-loads the knee joint entirely"),
    sub("bulgarian-split", ["knee"], "Unilateral loading reduces knee shear"),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
  ],

  "pistol-squat": [
    sub(
      "barbell-step-ups",
      ["knee"],
      "Controlled unilateral pattern, less depth"
    ),
    sub(
      "bulgarian-split",
      ["knee"],
      "Unilateral, rear-foot-elevated, controllable depth"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
  ],

  "sissy-squat": [
    sub(
      "hip-thrust",
      ["knee"],
      "Off-loads the knee, where the sissy squat loads it most"
    ),
    sub("bulgarian-split", ["knee"], "Unilateral knee-friendly pattern"),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
  ],

  "leg-extension": [
    sub(
      "bulgarian-split",
      ["knee"],
      "Compound unilateral replaces open-chain knee isolation"
    ),
    sub("hip-thrust", ["knee"], "Posterior-chain focus, minimal knee stress"),
    sub(
      "barbell-step-ups",
      ["knee"],
      "Unilateral, start low height, lower knee shear"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "goblet-squat",
      ["knee"],
      "Closed-chain pattern with controllable depth"
    ),
    sub(
      "seated-leg-curl",
      ["knee"],
      "Hamstring work sitting down, at a weight anyone can start from"
    ),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  lunges: [
    sub(
      "bulgarian-split",
      ["knee"],
      "Rear foot stable, with less knee shear than a forward lunge"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "barbell-step-ups",
      ["knee"],
      "Vertical movement path, lower knee stress"
    ),
    sub("hip-thrust", ["knee"], "Off-loads the knee"),
  ],

  "walking-dumbbell-lunges": [
    sub(
      "bulgarian-split",
      ["knee"],
      "Static rear-foot position removes walking-lunge impact"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "barbell-step-ups",
      ["knee"],
      "Controlled unilateral with lower knee shear"
    ),
  ],

  "bodyweight-lunge": [
    sub(
      "bulgarian-split",
      ["knee"],
      "Static rear-foot position removes forward-lunge knee shear"
    ),
    sub(
      "goblet-box-squat",
      ["knee"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub("barbell-step-ups", ["knee"], "Lower-impact unilateral alternative"),
  ],

  // Bodyweight and goblet patterns — only swap if the user's knee
  // condition is flagged. For most "knee" labels these are already
  // safe, but we provide lighter alternatives for worst-case use.
  "zercher-squat": [
    sub("goblet-squat", ["knee"], "Lighter front-loaded alternative"),
    sub(
      "goblet-box-squat",
      ["knee", "lower_back"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "bulgarian-split",
      ["knee", "lower_back"],
      "Unilateral knee-friendly pattern"
    ),
  ],

  // ═══════════════════════════════════════════════════════════════════════
  // SHOULDER — pressing and overhead patterns that need substitutes
  // ═══════════════════════════════════════════════════════════════════════

  "overhead-press": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path removes impingement arc and reduces wrist extension"
    ),
    sub(
      "db-shoulder-press",
      ["wrist", "lower_back"],
      "Neutral grip keeps the wrist aligned with the forearm"
    ),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow", "lower_back"],
      "A fixed path and shorter range spare the stabilisers, wrist and elbow"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Neutral-grip press below the overhead arc, with dumbbells a home gym has"
    ),
    sub(
      "push-ups",
      ["shoulder"],
      "Pressing below the overhead arc, with the shoulder blades free to move"
    ),
  ],

  "smith-shoulder-press": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path, shoulder and wrist friendly"
    ),
    sub("db-shoulder-press", ["wrist"], "Neutral-grip alternative"),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane with limited elbow ROM"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Neutral-grip press below the overhead arc, with dumbbells a home gym has"
    ),
    sub(
      "push-ups",
      ["shoulder"],
      "Pressing below the overhead arc, with the shoulder blades free to move"
    ),
  ],

  "arnold-press": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path, shoulder and wrist friendly"
    ),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Machine-controlled, reduced stabiliser and joint load"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Neutral-grip press below the overhead arc, with dumbbells a home gym has"
    ),
    sub(
      "push-ups",
      ["shoulder"],
      "Pressing below the overhead arc, with the shoulder blades free to move"
    ),
  ],

  // DB overhead press (the non-barbell variant). Template alts currently
  // point at "Lateral Raise" which is a hypertrophy-stimulus downgrade.
  // The landmine and machine press options preserve the pressing pattern
  // while being shoulder-friendly.
  "db-shoulder-press": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path removes impingement arc and reduces wrist extension"
    ),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane, limited elbow ROM"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Inclined pressing preserves the pattern with friendlier wrist loading"
    ),
    sub(
      "push-ups",
      ["shoulder"],
      "Pressing below the overhead arc, with the shoulder blades free to move"
    ),
  ],

  // Pike push-up — bodyweight vertical press. Irritates shoulder in the
  // bottom position AND loads the wrist heavily. Substitutes must spare
  // whichever is flagged.
  "pike-push-up": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path eliminates overhead impingement and wrist extension"
    ),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Machine-controlled plane, limited ROM"
    ),
    sub("db-shoulder-press", ["wrist"], "Neutral-grip seated alternative"),
    sub(
      "push-ups",
      ["shoulder"],
      "Horizontal press pattern avoids overhead impingement (still wrist-loaded)"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Neutral-grip press below the overhead arc, with dumbbells a home gym has"
    ),
  ],

  "bench-press": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane, neutral grip option, limited ROM spares every upper-body joint"
    ),
    sub(
      "db-bench",
      ["wrist", "elbow"],
      "Neutral-grip DB spares wrist and elbow from barbell supinated load"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip DB spares the wrist and stabilises the shoulder"
    ),
    sub(
      "barbell-floor-press",
      ["shoulder"],
      "Shorter range, with no stretch at the bottom to irritate the shoulder"
    ),
  ],

  "incline-bench": [
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip variant, friendlier on the shoulder and wrist"
    ),
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Machine-controlled plane and limited ROM"
    ),
  ],

  "decline-bench": [
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip variant with controlled ROM"
    ),
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane and joint-sparing ROM"
    ),
  ],

  // Dips — wrist-loaded, elbow-stressful at the bottom, shoulder
  // impingement risk for some. Need subs that can cover any combination.
  dips: [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane, limited ROM, neutral wrist option"
    ),
    sub(
      "db-bench",
      ["shoulder", "wrist", "elbow"],
      "Neutral-grip DB removes the deep dip stretch across every joint"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral grip, stable shoulder, wrist-friendly"
    ),
    sub(
      "close-grip-bench",
      [],
      "Removes the deep bottom-position shoulder stretch"
    ),
  ],

  "weighted-chest-dip": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane with limited joint ROM"
    ),
    sub(
      "db-bench",
      ["shoulder", "wrist", "elbow"],
      "Neutral-grip DB press removes the deep stretch and shares the load across joints"
    ),
    sub("incline-db-press", ["shoulder", "wrist"], "Neutral-grip variant"),
    sub("close-grip-bench", [], "Removes bottom-position shoulder stretch"),
  ],

  "barbell-upright-row": [
    sub(
      "face-pulls",
      ["shoulder", "elbow", "wrist"],
      "Light load, external rotation, neutral-grip rope"
    ),
    sub(
      "lateral-raise",
      ["shoulder", "elbow"],
      "Lower-ROM alternative without impingement or heavy elbow load"
    ),
  ],

  // Vertical pulling — neutral grip is friendlier than pronated for
  // shoulders, and lat pulldowns / supported rows replace chin/pull-up
  // elbow stress.
  "pull-ups": [
    sub(
      "lat-pulldown",
      ["shoulder", "elbow"],
      "Neutral / wide-grip options, controlled ROM spares the elbow"
    ),
    sub(
      "chest-supported-db-row",
      ["shoulder", "lower_back", "elbow"],
      "Horizontal pulling with chest support removes overhead and elbow stress"
    ),
    sub(
      "chin-ups",
      ["shoulder"],
      "Supinated grip externally rotates the shoulder into a friendlier position (still elbow-loaded)"
    ),
    sub(
      "inverted-row",
      ["shoulder", "elbow"],
      "Bodyweight row with a neutral grip: no overhead pull and less strain at the elbow"
    ),
    sub(
      "db-row",
      ["shoulder", "elbow"],
      "Supported one-arm row with a neutral grip"
    ),
  ],

  // The assisted and the lowering-only pull-up hang from the same bar.
  "band-assisted-pull-up": [
    sub(
      "lat-pulldown",
      ["shoulder", "elbow"],
      "Neutral / wide-grip options, controlled ROM spares the elbow"
    ),
    sub(
      "chest-supported-db-row",
      ["shoulder", "lower_back", "elbow"],
      "Horizontal pulling with chest support removes overhead and elbow stress"
    ),
    sub(
      "inverted-row",
      ["shoulder", "elbow"],
      "Bodyweight row with a neutral grip: no overhead pull and less strain at the elbow"
    ),
    sub(
      "db-row",
      ["shoulder", "elbow"],
      "Supported one-arm row with a neutral grip"
    ),
  ],
  "pull-up-negative": [
    sub(
      "lat-pulldown",
      ["shoulder", "elbow"],
      "Neutral / wide-grip options, controlled ROM spares the elbow"
    ),
    sub(
      "chest-supported-db-row",
      ["shoulder", "lower_back", "elbow"],
      "Horizontal pulling with chest support removes overhead and elbow stress"
    ),
    sub(
      "inverted-row",
      ["shoulder", "elbow"],
      "Bodyweight row with a neutral grip: no overhead pull and less strain at the elbow"
    ),
    sub(
      "db-row",
      ["shoulder", "elbow"],
      "Supported one-arm row with a neutral grip"
    ),
  ],

  // Chin-ups — elbow-flexion under bodyweight load, worst for tennis /
  // golfer's elbow. Substitutes preserve vertical pulling where the
  // elbow tolerates it and fall back to horizontal otherwise.
  "chin-ups": [
    sub(
      "lat-pulldown",
      ["elbow", "shoulder"],
      "Controlled cable load, neutral grip option"
    ),
    sub(
      "chest-supported-db-row",
      ["elbow", "shoulder", "lower_back"],
      "Horizontal pulling removes the elbow-heavy vertical stress"
    ),
    sub(
      "seated-row",
      ["elbow", "shoulder", "lower_back"],
      "Seated cable variant with controlled tension"
    ),
    sub(
      "inverted-row",
      ["shoulder", "elbow"],
      "Bodyweight row with a neutral grip: no overhead pull and less strain at the elbow"
    ),
    sub(
      "db-row",
      ["shoulder", "elbow"],
      "Supported one-arm row with a neutral grip"
    ),
  ],

  // Barbell curl — supinated load at end-range, tough on both wrist
  // and elbow (especially medial epicondylitis / golfer's elbow).
  "barbell-curl": [
    sub(
      "hammer-curl",
      ["wrist", "elbow"],
      "Neutral grip reduces wrist extension and elbow pronation stress"
    ),
    sub(
      "cable-curl",
      ["wrist", "elbow"],
      "Cable smooths the strength curve and spares end-range elbow stress"
    ),
    sub(
      "incline-db-curl",
      ["wrist"],
      "Neutral-to-supinated DB path is wrist-friendlier than barbell"
    ),
    sub(
      "ez-bar-curl",
      ["wrist"],
      "Angled grip reduces wrist stress (still loaded elbow flexion)"
    ),
    sub(
      "cross-body-hammer-curl",
      ["elbow", "wrist"],
      "Neutral grip across the body spares the inside of the elbow"
    ),
  ],

  // Close-grip bench — heavy elbow-extension lockout AND wrist stress.
  "close-grip-bench": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane and limited ROM spare the elbow"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip dumbbell press, easier on the wrist than a barbell"
    ),
    sub(
      "rope-tricep-pushdown",
      ["wrist", "elbow"],
      "Cable isolates triceps with elbow- and wrist-friendly neutral rope"
    ),
  ],

  // Skull crushers — heavy loaded elbow extension + wrist.
  "skull-crushers": [
    sub(
      "rope-tricep-pushdown",
      ["wrist", "elbow"],
      "Cable + rope keeps wrist neutral and elbow tension smoother"
    ),
    sub(
      "overhead-cable-tricep-extension",
      ["elbow"],
      "Cable variant smooths loading; uses rope (neutral grip)"
    ),
    sub(
      "tricep-kickback",
      ["wrist", "elbow"],
      "Light load, neutral grip, controllable ROM"
    ),
  ],

  // Overhead tricep extension — loaded elbow extension, often aggravates
  // medial elbow for bench / heavy-pressing lifters.
  "overhead-extension": [
    sub(
      "rope-tricep-pushdown",
      ["elbow", "wrist"],
      "Cable isolates triceps with neutral-grip rope"
    ),
    sub(
      "tricep-kickback",
      ["elbow", "wrist"],
      "Light load, easier on the elbow and wrist"
    ),
  ],

  // Push-ups — bodyweight wrist extension. Elbow is usually fine.
  "push-ups": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Removes the wrist-extended bodyweight pattern entirely"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip dumbbell press, with the wrist in line with the forearm"
    ),
  ],

  // The easier push-ups bend the wrist back as a full one does.
  "wall-push-up": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Removes the wrist-extended bodyweight pattern entirely"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip dumbbell press, with the wrist in line with the forearm"
    ),
  ],
  "incline-push-up": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Removes the wrist-extended bodyweight pattern entirely"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip dumbbell press, with the wrist in line with the forearm"
    ),
  ],
  "knee-push-up": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Removes the wrist-extended bodyweight pattern entirely"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist"],
      "Neutral-grip dumbbell press, with the wrist in line with the forearm"
    ),
  ],

  // Diamond push-ups — narrow wrist angle AND heavy triceps/elbow load.
  "diamond-push-ups": [
    sub(
      "chest-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Removes the narrow-grip wrist extension AND elbow lockout"
    ),
    sub(
      "rope-tricep-pushdown",
      ["wrist", "elbow"],
      "Cable isolates triceps with a wrist-neutral grip"
    ),
  ],

  // Front squat — the front-rack position is famously hard on the
  // wrists. Goblet squat holds the load at the chest with no rack.
  "front-squat": [
    sub(
      "goblet-squat",
      ["knee", "wrist"],
      "Held at the chest with no rack position, so lighter and easier on the wrist"
    ),
    sub(
      "goblet-box-squat",
      ["knee", "lower_back", "wrist"],
      "A squat a beginner can do on the first day, to a depth the bench sets"
    ),
    sub(
      "bulgarian-split",
      ["knee", "lower_back", "wrist"],
      "No front-rack requirement, unilateral knee-friendly"
    ),
    sub(
      "hip-thrust",
      ["knee", "wrist"],
      "Off-loads the knee, bar across hips not in the rack"
    ),
    sub("hack-squat", ["wrist"], "No rack position, shoulder-pad loading"),
    sub(
      "glute-bridge",
      ["knee", "lower_back"],
      "The hip thrust's pattern from the floor, with no load on the spine or the knee"
    ),
  ],

  // Tricep dips: the shoulder at the bottom, the elbow at the lockout and
  // the wrist under the body's weight. Cable or dumbbell triceps work spares
  // all three.
  "tricep-dips": [
    sub(
      "rope-tricep-pushdown",
      ["shoulder", "elbow", "wrist"],
      "Arms at the sides and a smooth cable load through the elbow"
    ),
    sub(
      "tricep-kickback",
      ["shoulder", "elbow", "wrist"],
      "Light dumbbell triceps work with the shoulder at rest"
    ),
  ],

  // A supinated dumbbell curl loads the inside of the elbow; a neutral grip
  // or a cable spares it.
  "db-curl": [
    sub(
      "hammer-curl",
      ["elbow", "wrist"],
      "Neutral grip takes the strain off the inside of the elbow"
    ),
    sub(
      "cable-curl",
      ["elbow", "wrist"],
      "Smooth cable load through the elbow's painful arc"
    ),
    sub(
      "cross-body-hammer-curl",
      ["elbow", "wrist"],
      "Neutral grip across the body spares the inside of the elbow"
    ),
  ],

  "handstand-push-ups": [
    sub(
      "landmine-press",
      ["shoulder", "wrist"],
      "Angled path removes the impingement arc"
    ),
    sub(
      "shoulder-press-machine",
      ["shoulder", "wrist", "elbow"],
      "Controlled plane and limited range"
    ),
    sub(
      "incline-db-press",
      ["shoulder", "wrist", "lower_back"],
      "Neutral-grip press below the overhead arc, with dumbbells a home gym has"
    ),
    sub(
      "push-ups",
      ["shoulder"],
      "Pressing below the overhead arc, with the shoulder blades free to move"
    ),
  ],
};

/**
 * Find the first substitute whose `safeFor` covers ALL of the user's
 * contraindicated injuries AND whose id is not already in `excludeIds`.
 * Returns null if no substitute clears every injury — caller should
 * keep the original exercise with a user-visible warning note.
 *
 * `excludeIds` is how `applyInjuryFilters` prevents duplicate-stacking
 * when multiple contraindicated exercises on the same day would
 * otherwise all swap to the same safe candidate (e.g. a knee user's
 * Barbell Squat AND Leg Press both picking Bulgarian Split Squat
 * would leave two BSS entries in a row). Passing the day's already-
 * present ids in `excludeIds` forces the second swap to continue
 * down the ordered candidate list to the next safe option (e.g. Hip
 * Thrust), preserving pattern diversity and total work.
 */
export function findSafeSubstitute(
  originalId: string,
  userInjuries: readonly string[],
  excludeIds?: ReadonlySet<string>,
  /**
   * Optional equipment predicate. The substitution map is curated for SAFETY
   * and knows nothing about what the user owns, so it happily prescribed a
   * machine leg curl and a shoulder-press machine to home-gym users — 18 of
   * those in a 216-config audit, and the only equipment violations left once
   * the exercise bank gained home/minimal coverage.
   *
   * Applied as a PREFERENCE with a fallback, never as a hard filter: if the
   * only movement that spares the injury needs a machine, the injured user
   * gets it and can substitute manually. Safety outranks convenience, in that
   * order and no other — the same precedence the equipment filter uses in
   * reverse.
   */
  isAvailable?: (exerciseId: string) => boolean,
  /**
   * Optional preference that ranks below equipment: among the substitutes
   * the equipment preference leaves, the first this accepts, else the first
   * of them. The injury filter passes the week's cap on one lift
   * (`MAX_WEEKLY_LIFT_EXPOSURES`), so a swap prefers a lift the week has
   * fewer than twice. Never a filter: it can't leave an injury unswapped.
   */
  isPreferred?: (exerciseId: string) => boolean
): SafeSubstitute | null {
  const candidates = INJURY_SUBSTITUTIONS[originalId];
  if (!candidates || candidates.length === 0) return null;

  // Normalise injury strings to the InjuryCategory subset we handle.
  const relevant = userInjuries.filter(
    (i): i is InjuryCategory =>
      i === "knee" ||
      i === "shoulder" ||
      i === "lower_back" ||
      i === "wrist" ||
      i === "elbow"
  );
  if (relevant.length === 0) return null;

  const safe: SafeSubstitute[] = [];
  for (const candidate of candidates) {
    const clears = relevant.every((injury) =>
      candidate.safeFor.includes(injury)
    );
    if (!clears) continue;
    if (excludeIds && excludeIds.has(candidate.id)) continue;
    safe.push(candidate);
  }
  if (safe.length === 0) return null;
  // Prefer one the user can actually perform; fall back to the safest
  // available option regardless of equipment.
  const performable = isAvailable
    ? safe.filter((c) => isAvailable(c.id))
    : safe;
  const pool = performable.length > 0 ? performable : safe;
  return pool.find((c) => isPreferred?.(c.id)) ?? pool[0];
}
