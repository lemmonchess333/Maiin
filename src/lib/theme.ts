/**
 * The sport and food colours as they stand on a LIGHT ground, for what
 * cannot read a CSS variable: a map's paint, a canvas. `THEME.running` and
 * its fellows are the dark theme's (and a share card's, a Live Activity's
 * and a video's, which are dark in both themes).
 *
 * In the page itself use neither. `dataColour("running")` follows the
 * theme, in a `style`, an SVG attribute or a chart's `stroke`, and a hex
 * with an alpha glued on (`${THEME.running}1F`) is that call with a second
 * argument.
 */
export const DATA_LIGHT = {
  running: "#E43F66",
  lifting: "#6F61EF",
  nutrition: "#D95300",
  teal: "#006C9E",
} as const;

export type DataColour = keyof typeof DATA_LIGHT;

/** A data colour that follows the theme: `dataColour("lifting", 0.12)`. */
export function dataColour(name: DataColour, alpha?: number): string {
  return alpha === undefined
    ? `hsl(var(--${name}))`
    : `hsl(var(--${name}) / ${alpha})`;
}

// The dark theme's accents, and what is drawn in them whatever the theme:
// see DATA_LIGHT for the light page's.
export const THEME = {
  // Dark mode backgrounds — the DS3 neutrals, mirroring `.dark` in
  // index.css (page, card, raised). The run surfaces paint these directly
  // because they are always dark, whatever the app theme.
  bg: "#0E0E11",
  surface: "#17171B",
  elevated: "#212127",

  // Accent colours (sport-specific — desaturated for calm dark mode)
  running: "#D4637A",
  runningLight: "#E08A9B",
  lifting: "#7B72E9",
  liftingLight: "#9590E0",
  /** The exercise drawings' two purples (`scripts/art/form-art-shade.py`
   *  paints them): the muscles a lift is for, and the ones that help. For a
   *  key beside a drawing, never for text or a control. */
  drawingMain: "#5C48EB",
  drawingHelping: "#BEB4FA",
  brand: "#7B72E9",
  brandLight: "#9590E0",
  /* Amber — the WARNING family (Run7 Q10; D19 made `warning` its alias
     on 2026-08-22, so the two are one value now). Tailwind amber-600
     base with an amber-500 step for dark-mode visibility. Severity =
     warning surfaces + icons only; never a CTA fill, and never for
     food/calorie context — that is `semantic.nutrition` (#D9884E). */
  amber: "#D97706",
  amberLight: "#F59E0B",
  /* Darker brand step for filled primary CTAs (Join, Follow, Invite,
     post-confirm pills). Use when text sits *on* the colour — the
     lighter `brand` is borderline for WCAG AA on white text at 14–15px.
     Tints (`${THEME.brand}14`) keep using `brand`. */
  brandStrong: "#6560C8",
  /* The brand purple's ramp, step for step the `--ds-purple-*` hexes in
     tokens.css (pinned by colorCanonical.test.ts), for the places a colour
     has to be a JS value: an SVG gradient stop, a canvas. 400, 500 and 600
     are brandLight, brand and brandStrong. The streak flame's tiers are
     built from it. */
  purpleRamp: {
    50: "#F5F4FE",
    100: "#ECEAFE",
    200: "#D9D5FA",
    400: "#9590E0",
    500: "#7B72E9",
    600: "#6560C8",
    700: "#4E4AA8",
  },

  // Semantic — harmonised hues, calmer saturation
  semantic: {
    activity: "#7B72E9", // purple — lifting
    hydration: "#52A3BD", // teal — water
    vitals: "#D4637A", // coral — running (heart rate has its own scale, ending in `hrZoneMax`)
    nutrition: "#D9884E", // warm orange — food, calories, macros
    positive: "#4DB872", // green — a done state, beside its tick
    negative: "#EF4444", // red — errors and destructive actions (DS10 call 2)
  },

  // Food-specific action colour — aligned to semantic.nutrition (#D9884E)
  // so the Food camera shutter, viewfinder, and calorie ring speak one
  // unified warm nutrition hue without a competing vermilion red-orange.
  food: {
    scan: "#D9884E",
    scanLight: "#E6A06C",
  },

  /* Semantic aliases. `warning` was #D9884E — byte-identical to
     semantic.nutrition — for its whole life, which meant CLAUDE.md's
     warning-register rule bought nothing visual: every warning rendered
     in the food colour (D19). Split 2026-08-22 (owner-delegated): warning
     IS the amber family now, same value as THEME.amber, matching the CSS
     ramp that was already amber (--warning light ≈ amber-700, dark =
     amber-500). Fill/icon use only; TEXT takes hsl(var(--warning-strong)).
     `success` is a value-alias of semantic.positive, pinned in
     colorCanonical.test.ts. `danger` is the error red, the dark theme's
     `--destructive` to a channel, and `semantic.negative` with it. Coral
     means running only (DS10 call 2): an error is red with its icon, and
     slow and behind are neutral with their chevron or word. */
  success: "#4DB872",
  warning: "#D97706",
  danger: "#EF4444",
  teal: "#52A3BD",

  // Text — softer contrast, not harsh white
  textPrimary: "#E0E0E5",
  textSecondary: "rgba(255,255,255,0.60)",
  textMuted: "rgba(255,255,255,0.22)",

  /* Photo scrim — legibility gradient stops for text overlaid on
     editorial photography (Social uplift v3). Theme-INDEPENDENT by
     design: text on a photo reads white-over-dark-scrim in both
     light and dark mode (the photo, not the theme, is the surface). */
  scrim: "rgba(0,0,0,0.55)",
  scrimSoft: "rgba(0,0,0,0.15)",

  // Light mode text helpers
  /* `text.muted` (#8E8E93) was deleted in the 2026-08-22 owner-decided
     consolidation: it was a FIXED grey serving both themes, measuring
     2.53–3.26:1 across the light surfaces it actually rendered on and
     failing dark's muted tiles too. The muted-text identity is the
     theme-aware `--muted-foreground` token — `text-muted-foreground` in
     className contexts, `"hsl(var(--muted-foreground))"` in style/JS
     contexts. Do not reintroduce a JS hex for secondary text; the one
     legitimate literal left is `runLiveActivity.ts` (native plugin,
     always-dark overlay, no CSS vars). */

  // Neutral backgrounds
  neutral: {
    50: "#FAFAFA",
    100: "#F2F2F7", // iOS system grouped background
    200: "#E5E5EA",
    300: "#D1D5DB", // gray-300 — disabled / empty-state grey
  },

  // Achievement / rank tier metallics. Single source for
  // bronze/silver/gold/platinum medals so the former hardcoded copies
  // (badges TIER_COLORS, challenges TIER_COLORS, ChallengeList rank chips)
  // no longer drift out of sync.
  tier: {
    bronze: "#CD7F32",
    silver: "#C0C0C0",
    gold: "#FFD700",
    platinum: "#E5E4E2",
  },

  // Calendar dot colours — only TWO, ever
  calendar: {
    liftDay: "#7B72E9", // purple dot = lift day (matches lifting)
    runDay: "#D4637A", // coral dot = run day (matches running)
  },

  /* The chrome's colours for inline styles (DS10 call 1): an icon, a
     tint or a line that is not the person's
     data is neutral, so purple means lifting and the brand lives in the
     mark and the art. `text` and `tint` follow the theme through the
     tokens; `grey` is the one literal, for what cannot read a CSS
     variable (a map's paint, a canvas). */
  chrome: {
    text: "hsl(var(--foreground))",
    muted: "hsl(var(--muted-foreground))",
    tint: "hsl(var(--foreground) / 0.08)",
    grey: "#A1A1AA",
    /* The text colour as a literal, per theme: a line on a map. */
    line: { dark: "#F4F4F6", light: "#0E0E11" },
  },

  // Unified icon background: the chrome's tint (DS10 call 1).
  iconBg: "hsl(var(--foreground) / 0.08)",

  /* Macro colours, the dark theme's: unified warm Nutrition terracotta
     (#D9884E, matching semantic.nutrition) for all labelled individual
     macro bars, sparklines, and tiles. Keeping Nutrition inside a single
     domain hue eliminates the 7-hue collision on Home and Food while
     clearing 5.9:1 on dark cards (#1F1F24) and 6.45:1 on #17171B.
     Multi-part stacked/donut charts without inline segment labels use
     `MACRO_SPLIT_DARK` / `MACRO_SPLIT_LIGHT` below (3 luminance-stepped
     tones inside this same warm hue family). */
  macros: {
    calories: "#EF4444", // Tailwind red-500 (legacy key; unused on Food)
    protein: "#D9884E", // warm nutrition terracotta
    carbs: "#D9884E", // warm nutrition terracotta
    fat: "#D9884E", // warm nutrition terracotta
  },

  // The Food calorie ring's shades around the food orange
  // (`semantic.nutrition`, #D9884E). The ring was brand purple until the
  // owner's Food call of 2026-09-28: food is orange on Home's food card,
  // in Analytics and on the rest of this page, and the ring was the one
  // purple thing on it. Named here (Food7) so the Food hero's focal
  // colour isn't a stray hex in CalorieRing.tsx.
  calorieRing: {
    /* The overshoot orange, a fill only: the ring's second lap past the
       target, the week strip's over-target lap and the drill-down bar
       past it. The `--nutrition-strong` light value. */
    deep: "#A34B08",
  },

  // Swipe-action colours (FoodRow). Deliberate iOS-HIG system tones —
  // chosen over the previous #EF4444 / slate #4B5563 pair because they
  // sit better against the warm light surfaces. Tokenised here (Food7)
  // without changing the values; transient (swipe only), so not part of
  // the resting-viewport palette.
  swipe: {
    destructive: "#FF3B30", // iOS system red — delete
    neutral: "#48484A", // neutral dark grey — edit
  },

  // Charts
  chartGrid: "rgba(255,255,255,0.05)",
  chartTooltipBg: "#242429",

  /* A finished run's route and its splits' bars, shaded by pace within the
     running coral (owner, 29 November 2026, approving the moments'
     mockups): a faster stretch deeper, a slower one lighter, the run's own
     average the coral itself. One hue, so coral still means running and
     the finish keeps to one colour (§14m rules 11 and 13); the steps
     differ in lightness, so they read in any colour vision, the light to
     dark scale DS10 call 2 asks for. Each neighbouring step is 15 or more
     apart (CIEDE2000) in normal vision and at deuteranopia and protanopia
     severity 100; `paceScale.test.ts` measures it. Read by `routePace.ts`. */
  routePace: {
    fast: "#A8344F",
    average: "#D4637A",
    slow: "#EDA8B7",
  },
  /* Heart-rate zone 5, the hottest step of the zones' scale (teal, green,
     amber, orange, then this; RunBottomSheet). A raspberry, so it is
     neither the running coral nor the error red: 17.0 from coral and 26.8
     from #EF4444 in normal vision (CIEDE2000). Against zone 4's orange
     it measures 40.3 normal, 40.2 deutan 100 and 49.9 protan 100; its nearest other zone is teal,
     11.1 at deutan 100. It is the 10 px dot beside "HR Z5", 3.2:1 on the stats
     pill: under 4.5:1, so the bpm keeps the stat colour. The steps that
     clear 4.5:1 there are violet (lifting's purple), pale, under 15 from
     coral, or under 9.6 from teal under colour blindness. `paceScale.test.ts` holds
     the numbers. */
  hrZoneMax: "#CD1D93",
  /* Heart-rate zone 4, between zone 3's amber and zone 5's raspberry: a
     clear orange, in both themes and on the live run. It was the warning
     amber, which stands 1.06:1 beside zone 3 in dark and was the duller of
     the two, so the harder zone looked the easier. 22.4 from zone 3 in
     normal vision and 11.2 at deutan 100 (CIEDE2000); 5.0:1 on the dark
     card and 3.6:1 on the white one. */
  hrZoneHard: "#EA580C",
} as const;

export type MacroKey = keyof typeof THEME.macros;

/**
 * Medal colours for leaderboard ranks 1/2/3 (gold/silver/bronze), derived
 * from the canonical `THEME.tier` set. The single source for the rank chips
 * on `LeaderboardRow` and the challenge leaderboards: index by `rank - 1`.
 */
export const RANK_COLORS = [
  THEME.tier.gold,
  THEME.tier.silver,
  THEME.tier.bronze,
] as const;

/**
 * The light theme's macros, all the light food orange (`--nutrition`):
 * 4.02:1 on a card, 3.01:1 on a track over the page. All three individual labelled
 * macro progress bars, sparklines, and swatches speak one Nutrition hue so
 * Home and Food never collide with Lifting purple, Running coral, or Water
 * teal.
 */
export const MACROS_LIGHT = {
  protein: DATA_LIGHT.nutrition,
  carbs: DATA_LIGHT.nutrition,
  fat: DATA_LIGHT.nutrition,
} as const;

/** Words in the food orange on a light surface: `--nutrition-strong`. The
 *  macros' own words are the text colour, so there is no step for them. */
export const MACROS_TEXT_LIGHT = {
  nutrition: "#A03D00",
} as const;

/**
 * 3-step monochrome luminance ramp inside the single warm Nutrition hue
 * (~25° terracotta) for multi-part stacked/donut charts without inline
 * segment labels (`MacroDistribution`) — same single-hue
 * pattern as `THEME.routePace`.
 *
 * Every adjacent pair clears ≥ 15.9 CIEDE2000 in normal, deuteranopia 100,
 * and protanopia 100 vision, and every step clears ≥ 3:1 fill contrast on
 * its theme's card (`macroPalette.test.ts` measures every pair).
 */
export const MACRO_SPLIT_DARK = {
  protein: "#D9884E", // canonical nutrition terracotta (5.92:1 on #1F1F24)
  carbs: "#F5D2B0", // warm sand/apricot (11.51:1 on #1F1F24)
  fat: "#A85924", // deep roasted terracotta (3.22:1 on #1F1F24)
} as const;

export const MACRO_SPLIT_LIGHT = {
  protein: "#A03D00", // the food orange's text step (6.7:1 on #FFFFFF)
  carbs: "#E5752A", // the food orange, lighter (3.1:1 on #FFFFFF)
  fat: "#4A1C04", // espresso (14.5:1 on #FFFFFF)
} as const;

/** Over-target colour: amber for modest overshoot (≤15%), deep red for substantial. */
// Deliberately removed — previously ramped numbers/bars on the Food hero
// from amber to deep red when over target. Going over isn't a failure
// state; the UI now simply keeps the base macro/ring colour and lets the
// overshoot speak for itself via the "over" label and the tertiary value.
