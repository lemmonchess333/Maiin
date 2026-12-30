/**
 * The run HUD's small-text treatments, as two named roles.
 *
 * D18. Before this, the active-run sheet carried FOUR arbitrary treatments
 * across eighteen sites — 8px at 25% white, 9px at 28%, 9px at 30%, 9px at
 * 40%, 10px at 35% — none of them a token, none of them agreeing, and all
 * of them failing two documented rules at once. Measured off the first
 * capture frame the run HUD has ever had:
 *
 *   TIME / KM / pace unit   9px   2.50:1
 *   CAL / ELEV / SPLITS     8px   2.15:1
 *   LOCK / PAUSE / HOLD     9px   2.22:1
 *
 * Against a documented 11px floor (`SectionLabel`'s own docstring calls
 * 11px "the app-wide minimum text size (accessibility floor)") and WCAG
 * AA's 4.5:1 for body text. Roughly half of each — on the one screen in
 * the app people read while moving, outdoors, at arm's length, in daylight.
 *
 * 50% white is where 4.5:1 actually lands on this surface, and it is
 * derived rather than picked: the sheet's near-black ground is about
 * rgb(22,22,26), 50% white composites to rgb(139,139,141), and that gives
 * ~5.3:1 — AA with margin rather than exactly on the line.
 *
 * Kept as plain style fragments rather than Tailwind classes because this
 * sheet styles inline throughout (it animates `top` through a motion value
 * and reads THEME colours in JS); introducing a second styling mechanism
 * for these eighteen sites would be the bigger inconsistency.
 *
 * Only `fontSize` and `color` live here — the two properties that were the
 * defect. Per-site `letterSpacing`, `marginTop` and width stay at their
 * call sites, because those are layout and differ legitimately.
 */

/**
 * A small size on the run sheet: `px` at the default text setting, growing
 * with the phone's larger text to about 1.4 times. The app's other small
 * text grows to double; these stop at 20px for 14, because three figures and
 * their captions share a row 280px wide on the smallest phone. The figures
 * themselves are sized to the screen and do not move.
 */
export function hudTextSize(px: number): string {
  return `clamp(${px}px, ${px / 16}rem, ${Math.round((px * 10) / 7)}px)`;
}

/**
 * The caption under a figure (Time, km, kcal, Elev, Splits) and under a
 * control. Sentence case with no letter-spacing, at the workout's own 14px:
 * it is read on the move. Units keep their symbols' own case: "km" and "kcal",
 * never "KM".
 */
export const HUD_CAPTION = {
  fontSize: hudTextSize(14),
  color: "rgba(255,255,255,0.5)",
} as const;

/**
 * Secondary DATA, not a caption — the km-progress rail's end labels and
 * the "AVG 5:42" line. A shade stronger than a caption because it carries
 * a value the athlete reads, rather than naming one.
 */
export const HUD_SECONDARY = {
  fontSize: hudTextSize(13),
  color: "rgba(255,255,255,0.55)",
} as const;

/**
 * The run's big figure, as wide as the phone allows: seven characters
 * ("1:12:34") fill a line at 24% of the width. An ultra past ten hours has
 * eight, and drops a size to stay inside the margins.
 */
export function heroFontSize(value: string): string {
  return value.length > 7
    ? "clamp(48px, 20vw, 88px)"
    : "clamp(56px, 24vw, 104px)";
}

/** The floor these exist to respect, so a test can assert against it. */
export const HUD_MIN_FONT_PX = 11;

/**
 * A destructive action's red on the run sheet, fixed rather than a theme
 * token: the sheet is dark in both themes, and the light theme's
 * `--destructive` measures 3.7:1 on it.
 */
export const HUD_DESTRUCTIVE = "#F37373";
