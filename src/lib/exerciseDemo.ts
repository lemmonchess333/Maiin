/**
 * Local exercise demo metadata and muscle mapping to react-body-highlighter IDs.
 * Resolves exclusively from Tropos's authored exercises and vetted local media.
 */

import { EXERCISES } from "@/lib/exercises";
import { toFine, type FineMuscle } from "@/features/program/muscleTaxonomy";

/**
 * Provenance of `images` (Demo1 lock) — it decides what the player may DO:
 *   - "vetted-sequence":  human-reviewed coach frames (Exercise.media, the
 *     D-LIFT-20 pipeline). The only kind allowed to auto-animate (the
 *     #1444/#1465 ping-pong player).
 *   - "reference-photos": borrowed free-exercise-db photos. Never a coherent
 *     motion sequence — rendered as static labelled start/finish only
 *     ("a wrong demo is worse than no demo").
 *   - "none": no images.
 * The rig demo is its own media kind, resolved by ExerciseFormContent via
 * getBodyDemo (it outranks both photo kinds).
 */
export type DemoMediaKind = "vetted-sequence" | "reference-photos" | "none";

export interface ExerciseDemo {
  name: string;
  category: string;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  images: string[];
  /** Provenance of `images` — see DemoMediaKind. */
  mediaKind: DemoMediaKind;
  /** Authored rep tempo "down-pause-up" seconds (Exercise.tempo) — drives the
   *  rig teaching-rep's phase durations via lib/exerciseTempo. */
  tempo?: string;
  tip?: string;
  /** Common form errors (D-LIFT-19) — surfaced as extra "watch out" cues. */
  commonMistakes?: string[];
}

/** Prefix an app-relative media path with the Vite base URL; pass http(s)
 *  URLs through unchanged. (D-LIFT-20 coach-demo assets live in /public.) */
function resolveMediaUrl(p: string): string {
  if (/^https?:\/\//.test(p)) return p;
  const base = import.meta.env.BASE_URL || "/";
  return `${base.replace(/\/$/, "")}/${p.replace(/^\//, "")}`;
}

// Mapping from free-exercise-db muscle names → react-body-highlighter IDs
const MUSCLE_MAP: Record<string, string> = {
  // Upper
  chest: "chest",
  biceps: "biceps",
  triceps: "triceps",
  forearms: "forearm",
  shoulders: "front-deltoids",
  "middle back": "upper-back",
  "lower back": "lower-back",
  lats: "upper-back",
  traps: "trapezius",
  neck: "neck",
  abdominals: "abs",
  obliques: "obliques",
  // Lower
  quadriceps: "quadriceps",
  hamstrings: "hamstring",
  glutes: "gluteal",
  calves: "calves",
  adductors: "adductor",
  abductors: "abductors",
};

/**
 * Local muscle label → free-exercise-db muscle names (which `MUSCLE_MAP` then
 * turns into react-body-highlighter IDs).
 *
 * ── Keyed off the TAXONOMY, not the raw label (11b) ──────────────────────
 *
 * This was a hand-maintained `Record<string, string[]>` over the raw
 * `muscleGroup` / `secondaryMuscles` strings — the FOURTH table in the app
 * mapping those labels to something, after `volumeModel`, the bank, and
 * `STORED_CATEGORY`. It had drifted the way an unpinned table does: an
 * unmapped label silently yields `[]`, so the exercise contributed NOTHING to
 * the body diagram, and nothing anywhere reported it.
 *
 * Measured before the change: **12 exercises highlighted no primary muscle at
 * all** — a lateral raise showing no shoulder (`side delts`), four chest
 * machines (`chest`), four rows (`mid back`), a leg raise (`lower abs`) and a
 * rack pull (`posterior chain`). Another 36 secondary attributions were
 * dropped, including `rhomboids` on twelve rows and `chest` on nine pressing
 * movements. Three keys were dead in the other direction (`upper back`,
 * `quadriceps`, `abductors`) — no exercise has ever used them, which is how a
 * table this wrong could look maintained.
 *
 * Keying on `FineMuscle` fixes the class rather than the instances: `toFine`
 * already owns label normalisation and alias handling, and its coverage test
 * fails on any DB label it does not know. So a new label can no longer reach
 * here unrecognised — it fails the taxonomy test first.
 */
const FINE_TO_DEMO_MUSCLES: Record<FineMuscle, string[]> = {
  UpperChest: ["chest", "shoulders"],
  LowerChest: ["chest"],
  ChestUnspecified: ["chest"],

  Lats: ["lats"],
  UpperBack: ["middle back"],
  Traps: ["traps"],
  LowerBack: ["lower back"],
  BackUnspecified: ["lats", "lower back", "middle back"],

  // The highlighter has `front-deltoids` / `back-deltoids`, but the
  // free-exercise-db vocabulary this maps INTO has only `shoulders`, which
  // `MUSCLE_MAP` resolves to `front-deltoids`. Splitting the diagram by head
  // means teaching `MUSCLE_MAP` a rear-delt name, which is a body-diagram
  // change rather than a label change — deliberately not bundled here.
  FrontDelts: ["shoulders"],
  SideDelts: ["shoulders"],
  RearDelts: ["shoulders"],
  RotatorCuff: ["shoulders"],
  DeltsUnspecified: ["shoulders"],

  Biceps: ["biceps"],
  Triceps: ["triceps"],
  Forearms: ["forearms"],

  Quads: ["quadriceps"],
  Hamstrings: ["hamstrings"],
  PosteriorChainUnspecified: ["hamstrings", "glutes", "lower back"],
  Glutes: ["glutes"],
  Adductors: ["adductors"],
  Gastrocnemius: ["calves"],
  Soleus: ["calves"],
  HipFlexors: ["quadriceps", "abdominals"],

  Abs: ["abdominals"],
  Obliques: ["obliques"],
  CoreUnspecified: ["abdominals", "obliques"],
};

/**
 * Labels that name a REGION rather than a muscle, so the taxonomy resolves
 * them to `null` (they earn no resistance volume). A body diagram still wants
 * to shade something for them, so they keep their own coarse mapping.
 *
 * `arms` is new: it was missing before, so `battle-ropes` dropped its only
 * secondary attribution.
 */
const COARSE_LABEL_MUSCLES: Record<string, string[]> = {
  cardio: ["quadriceps", "hamstrings", "calves", "glutes"],
  "full body": ["chest", "lats", "quadriceps", "shoulders", "abdominals"],
  legs: ["quadriceps", "hamstrings", "glutes"],
  arms: ["biceps", "triceps", "forearms"],
};

/** free-exercise-db muscle names for one local label; `[]` when the label
 *  names nothing the diagram can shade. */
export function demoMusclesForLabel(label: string): string[] {
  const fine = toFine(label);
  if (fine) return FINE_TO_DEMO_MUSCLES[fine];
  return COARSE_LABEL_MUSCLES[label.toLowerCase().trim()] ?? [];
}

// Valid muscle IDs accepted by react-body-highlighter
const VALID_MUSCLES = new Set([
  "trapezius",
  "upper-back",
  "lower-back",
  "chest",
  "biceps",
  "triceps",
  "forearm",
  "back-deltoids",
  "front-deltoids",
  "abs",
  "obliques",
  "adductor",
  "hamstring",
  "quadriceps",
  "abductors",
  "calves",
  "gluteal",
  "head",
  "neck",
  "knees",
  "left-soleus",
  "right-soleus",
]);

export function mapMuscles(names: string[]): string[] {
  return names
    .map((n) => MUSCLE_MAP[n.toLowerCase()] ?? null)
    .filter((m): m is string => m !== null && VALID_MUSCLES.has(m));
}

export function needsPosterior(muscles: string[]): boolean {
  const posterior = new Set([
    "upper-back",
    "lower-back",
    "trapezius",
    "hamstring",
    "gluteal",
    "calves",
    "back-deltoids",
  ]);
  return muscles.some((m) => posterior.has(m));
}

export function needsAnterior(muscles: string[]): boolean {
  const anterior = new Set([
    "chest",
    "biceps",
    "forearm",
    "front-deltoids",
    "abs",
    "obliques",
    "adductor",
    "quadriceps",
    "abductors",
  ]);
  return muscles.some((m) => anterior.has(m));
}

// Build an ExerciseDemo from local authored exercises.ts data
function buildLocalFallback(name: string): ExerciseDemo | null {
  const key = name.toLowerCase().trim();
  const match = EXERCISES.find(
    (ex) => ex.name.toLowerCase() === key || ex.id === key.replace(/\s+/g, "-")
  );
  if (!match) return null;

  const mapLocal = demoMusclesForLabel;

  return {
    name: match.name,
    category: match.category,
    equipment: match.equipment,
    primaryMuscles: mapLocal(match.muscleGroup),
    secondaryMuscles: (match.secondaryMuscles ?? []).flatMap(mapLocal),
    instructions: match.instructions ?? [],
    // Reviewed local coach-demo assets (Exercise.media, D-LIFT-20). Remote
    // free-exercise-db photo borrowing was removed (legal audit finding 2.2):
    // every catalogue exercise ships with Tropos's own drawn form guide.
    images: (match.media ?? []).map(resolveMediaUrl),
    // Exercise.media is the human-reviewed pipeline output — the only
    // provenance allowed to auto-animate (Demo1).
    mediaKind: (match.media ?? []).length > 0 ? "vetted-sequence" : "none",
    tempo: match.tempo,
    tip: match.tip,
    commonMistakes: match.commonMistakes,
  };
}

/**
 * Resolve local authored exercise demo metadata (instructions, cues, muscle
 * mapping, and any vetted local media). Never fetches third-party photos.
 */
export async function getExerciseDemo(
  name: string,
  _options: { preferLocal?: boolean } = {}
): Promise<ExerciseDemo | null> {
  void _options;
  return buildLocalFallback(name);
}
