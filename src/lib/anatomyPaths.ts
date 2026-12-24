/**
 * Bespoke smooth cubic-bezier anatomical body model for Tropos's Front and Back
 * muscle maps (`SessionMuscleMapCard`, `MuscleWeekCard`).
 *
 * ViewBox: `0 0 200 420`, strictly symmetrical around `x = 100`.
 * Paired muscle regions are authored once on the viewer-left half and mirrored
 * across `x = 100` so proportions stay mathematically balanced.
 *
 * The maps light these regions from the volume model's judgement muscles
 * (`muscleMapRegions.ts`), so a region id here is what that table names.
 */

import { DATA_LIGHT, THEME } from "@/lib/theme";

export type AnatomyTier = "low" | "mid" | "high";

/* Contrast-verified untrained body base (owner call, 28 Nov 2026):
   Light: calm iOS grouped-background grey (#e8e8f0) on white/pale card.
   Dark: #4E4E57, 2.2:1 on the #17171B card so untrained limbs and head stay
   legible while every lifting purple keeps CIEDE2000 >= 20 from it. */
export const ANATOMY_BODY_LIGHT = "#e8e8f0";
export const ANATOMY_BODY_DARK = "#4E4E57";

/* 3-tier lifting purple progression: the more sets, the further the muscle
   stands from the body — darkest on light's pale figure, lightest on dark's
   charcoal figure. Light's are the light theme's own brighter purples:
   dark's read as grey mauve on a pale body. */
export const ANATOMY_TIERS_LIGHT: Record<AnatomyTier, string> = {
  low: "#A79EFA", // hsl(246 90% 80%)
  mid: DATA_LIGHT.lifting,
  high: "#6051EC", // hsl(246 80% 62%)
};

export const ANATOMY_TIERS_DARK: Record<AnatomyTier, string> = {
  low: THEME.brandStrong,
  mid: THEME.lifting,
  high: THEME.liftingLight,
};

/** The fill opacity of a muscle drawn `faint` (lit, but below its range;
 *  Hist7 call 3), which its legend dot shares. */
export const ANATOMY_FAINT_OPACITY = 0.45;

export interface AnatomyRegion {
  readonly muscle: string;
  readonly side: "left" | "right" | "center";
  readonly d: string;
}

export interface AnatomyView {
  readonly viewBox: string;
  /** Unified smooth human contour rendered beneath muscle regions. */
  readonly silhouette: string;
  /** Subtle internal anatomical guide lines (clavicle, sternum, spine, knees). */
  readonly guides: readonly string[];
  /** Tappable / highlightable muscle paths keyed by taxonomy muscle id. */
  readonly regions: readonly AnatomyRegion[];
}

export const ANATOMY_VIEWBOX = "0 0 200 420";

/**
 * Mirror an SVG path string horizontally across `axisX` (default 100).
 * Supports absolute `M`, `L`, `C`, `Q`, and `Z` commands with numeric pairs.
 */
function mirrorPathX(d: string, axisX = 100): string {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+/g);
  if (!tokens) return d;
  const out: string[] = [];
  let i = 0;
  let cmd = "";
  while (i < tokens.length) {
    const t = tokens[i];
    if (/^[MLCQZ]$/.test(t)) {
      cmd = t;
      out.push(t);
      i += 1;
      continue;
    }
    const pairCount =
      cmd === "C" ? 3 : cmd === "Q" ? 2 : cmd === "M" || cmd === "L" ? 1 : 0;
    if (pairCount === 0) {
      i += 1;
      continue;
    }
    for (let p = 0; p < pairCount; p++) {
      const x = Number(tokens[i]);
      const y = Number(tokens[i + 1]);
      const mx = Number((axisX * 2 - x).toFixed(2));
      out.push(`${mx} ${y}`);
      i += 2;
    }
  }
  return out.join(" ");
}

/** Build a symmetrical left+right pair from a single viewer-left path. */
function pair(muscle: string, leftD: string): AnatomyRegion[] {
  return [
    { muscle, side: "left", d: leftD },
    { muscle, side: "right", d: mirrorPathX(leftD) },
  ];
}

/**
 * Unified athletic human silhouette (Front & Back share the same outer
 * standing envelope with balanced V-taper shoulders, sculpted arms, athletic
 * thighs, and natural stance).
 */
const SILHOUETTE_OUTLINE = [
  // Crown -> jaw -> neck -> upper trap slope -> broad athletic shoulder
  "M 100 14",
  "C 111 14 116 22 116 34",
  "C 116 45 111 54 107 58",
  "C 107 65 109 70 114 73",
  "C 124 78 138 80 149 86",
  // Right deltoid cap -> upper arm -> elbow -> muscular forearm -> wrist -> hand
  "C 160 93 164 106 162 122",
  "C 162 138 166 153 170 167",
  "C 176 183 180 199 183 216",
  "C 187 224 188 234 185 242",
  "C 182 247 176 246 174 239",
  "C 173 233 172 226 172 220",
  // Inner hand -> inner forearm -> inner elbow -> inner arm -> armpit
  "C 166 202 160 185 156 168",
  "C 150 152 145 137 141 122",
  // Athletic V-taper lat -> waist -> hip -> sweeping quad -> knee -> sculpted calf -> foot
  "C 140 140 135 160 130 179",
  "C 136 193 140 208 140 225",
  "C 141 249 138 274 134 297",
  "C 138 317 139 337 134 359",
  "C 132 371 131 381 131 389",
  "C 136 397 139 405 135 410",
  "C 129 413 119 411 116 404",
  "C 116 396 118 389 118 382",
  // Inner calf -> inner knee -> inner thigh -> crotch
  "C 114 362 112 338 115 312",
  "C 116 303 117 296 116 289",
  "C 112 267 107 244 103 220",
  "C 102 217 101 216 100 216",
  // Symmetrical viewer-left side back to crown
  "C 99 216 98 217 97 220",
  "C 93 244 88 267 84 289",
  "C 83 296 84 303 85 312",
  "C 88 338 86 362 82 382",
  "C 82 389 84 396 84 404",
  "C 81 411 71 413 65 410",
  "C 61 405 64 397 69 389",
  "C 69 381 68 371 66 359",
  "C 61 337 62 317 66 297",
  "C 62 274 59 249 60 225",
  "C 60 208 64 193 70 179",
  "C 65 160 60 140 59 122",
  "C 55 137 50 152 44 168",
  "C 40 185 34 202 28 220",
  "C 28 226 27 233 26 239",
  "C 24 246 18 247 15 242",
  "C 12 234 13 224 17 216",
  "C 20 199 24 183 30 167",
  "C 34 153 38 138 38 122",
  "C 36 106 40 93 51 86",
  "C 62 80 76 78 86 73",
  "C 91 70 93 65 93 58",
  "C 89 54 84 45 84 34",
  "C 84 22 89 14 100 14 Z",
].join(" ");

const FRONT_REGIONS: readonly AnatomyRegion[] = [
  // Upper traps (collar slope)
  ...pair(
    "trapezius",
    "M 89 72 C 80 78 68 82 57 86 C 67 89 79 89 89 84 C 91 80 91 75 89 72 Z"
  ),
  // Anterior deltoids (athletic rounded shoulder cap)
  ...pair(
    "front-deltoids",
    "M 55 87 C 44 92 38 103 39 118 C 44 123 51 122 57 116 C 61 108 63 96 61 89 C 59 87 57 87 55 87 Z"
  ),
  // Pectorals (organic curved lower pec sweeping up into sternum)
  ...pair(
    "chest",
    "M 98 93 C 87 91 73 91 63 95 C 60 103 61 114 65 121 C 73 125 85 125 94 121 C 97 119 98 116 98 111 Z"
  ),
  // Biceps (upper inner arm)
  ...pair(
    "biceps",
    "M 56 122 C 49 125 43 126 39 124 C 38 138 36 150 35 160 C 40 162 46 159 49 152 C 54 142 57 131 56 122 Z"
  ),
  // Forearms (tapered brachioradialis + flexors)
  ...pair(
    "forearm",
    "M 44 167 C 39 165 34 167 31 172 C 26 186 22 200 19 213 C 22 215 26 215 28 212 C 34 198 40 183 44 167 Z"
  ),
  // Abdominals — 3 clean paired sculpted segments along linea alba
  ...pair(
    "abs",
    "M 98 128 C 91 128 84 130 82 133 C 82 139 83 144 85 147 C 90 148 95 148 98 147 Z"
  ),
  ...pair(
    "abs",
    "M 98 151 C 91 151 85 152 84 155 C 84 161 85 166 87 169 C 91 170 95 170 98 169 Z"
  ),
  ...pair(
    "abs",
    "M 98 173 C 92 173 87 174 86 177 C 87 187 90 198 96 205 C 97 206 98 205 98 203 Z"
  ),
  // Obliques (tapering V-line flanks beside abs)
  ...pair(
    "obliques",
    "M 64 127 C 64 144 66 161 71 178 C 75 186 79 192 83 195 C 81 182 80 166 79 149 C 78 138 73 130 64 127 Z"
  ),
  // Quadriceps (sweeping vastus lateralis + rectus femoris + teardrop medialis)
  ...pair(
    "quadriceps",
    "M 63 214 C 59 237 61 264 67 288 C 72 292 80 290 84 283 C 87 264 88 241 85 220 C 79 214 70 212 63 214 Z"
  ),
  // Adductors (inner thigh)
  ...pair(
    "adductor",
    "M 88 221 C 89 240 88 260 85 276 C 90 261 94 242 96 223 C 94 220 91 220 88 221 Z"
  ),
  // Anterior calves (sculpted lower leg)
  ...pair(
    "calves",
    "M 66 308 C 63 326 64 347 70 374 C 74 376 78 375 80 372 C 84 351 86 329 82 310 C 77 306 71 306 66 308 Z"
  ),
];

const BACK_REGIONS: readonly AnatomyRegion[] = [
  // Trapezius (clean diamond upper + mid trap)
  ...pair(
    "trapezius",
    "M 98 73 C 89 75 76 80 63 86 C 72 95 83 110 94 128 C 96 130 98 129 98 126 Z"
  ),
  // Posterior deltoids (rounded shoulder cap)
  ...pair(
    "back-deltoids",
    "M 57 87 C 45 92 39 103 40 117 C 45 122 52 122 58 116 C 62 108 63 96 61 88 Z"
  ),
  // Upper back & Lats (rhomboids + wide tapering latissimus sweep close to traps)
  ...pair(
    "upper-back",
    "M 61 116 C 61 135 65 153 71 168 C 80 164 89 157 96 146 C 97 139 95 133 91 128 C 82 114 73 102 64 93 C 62 100 61 108 61 116 Z"
  ),
  // Triceps (horseshoe back of upper arm)
  ...pair(
    "triceps",
    "M 56 121 C 49 124 43 125 39 122 C 38 137 36 150 34 161 C 40 163 46 160 49 152 C 54 142 57 131 56 121 Z"
  ),
  // Forearms (extensors)
  ...pair(
    "forearm",
    "M 44 167 C 39 165 34 167 31 172 C 26 186 22 200 19 213 C 22 215 26 215 28 212 C 34 198 40 183 44 167 Z"
  ),
  // Lower back (erector spinae lumbar columns)
  ...pair(
    "lower-back",
    "M 98 151 C 90 159 81 166 73 171 C 74 179 78 184 85 187 C 91 188 96 187 98 184 Z"
  ),
  // Glutes (sculpted gluteus maximus)
  ...pair(
    "gluteal",
    "M 98 191 C 87 190 74 191 65 197 C 62 208 62 220 67 229 C 75 235 88 234 97 227 C 98 215 98 202 98 191 Z"
  ),
  // Hamstrings (biceps femoris + semitendinosus)
  ...pair(
    "hamstring",
    "M 66 234 C 63 252 64 273 70 291 C 76 293 83 291 87 284 C 91 268 94 250 95 234 C 86 238 75 238 66 234 Z"
  ),
  // Posterior calves (medial + lateral gastrocnemius heads)
  ...pair(
    "calves",
    "M 66 307 C 63 323 64 344 71 368 C 74 370 78 370 81 367 C 85 345 86 324 83 308 C 78 304 71 304 66 307 Z"
  ),
];

export const ANATOMY_FRONT: AnatomyView = {
  viewBox: ANATOMY_VIEWBOX,
  silhouette: SILHOUETTE_OUTLINE,
  guides: [
    // Subtle clavicle contour
    "M 66 89 Q 100 95 134 89",
    // Subtle sternum / linea alba centerline
    "M 100 96 L 100 198",
    // Subtle knee cap arcs
    "M 69 295 Q 75 299 81 295",
    "M 119 295 Q 125 299 131 295",
  ],
  regions: FRONT_REGIONS,
};

export const ANATOMY_BACK: AnatomyView = {
  viewBox: ANATOMY_VIEWBOX,
  silhouette: SILHOUETTE_OUTLINE,
  guides: [
    // Subtle spinal groove
    "M 100 76 L 100 186",
    // Subtle back-of-knee creases
    "M 69 298 Q 76 296 83 298",
    "M 117 298 Q 124 296 131 298",
  ],
  regions: BACK_REGIONS,
};
