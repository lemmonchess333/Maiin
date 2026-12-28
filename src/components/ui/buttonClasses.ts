/**
 * Button class logic — extracted from Button.tsx so it can be shared
 * without tripping react-refresh's "only export components" rule (a
 * component file may not also export plain functions). `Button` consumes
 * `buttonClasses` for its own className; semantically-correct NON-button
 * controls (navigation <Link>/<a>) import it directly to wear the same
 * look with the correct variant.
 */
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "destructive"
  | "destructive-tinted"
  | "ghost"
  | "outline"
  | "sport"
  | "sport-tinted"
  | "lifting-tinted"
  | "nutrition"
  | "nutrition-tinted"
  | "neutral";

export type ButtonSize = "sm" | "md" | "lg";

/** The quiet plate: a labelled button with no colour of its own, and a loose
 *  chip not yet picked. A grey fill is the button on a white card; on
 *  light's grey page, and on a sheet, which is that same grey, it is a
 *  white plate, as iOS draws one. Dark draws both the same.
 *
 *  The ground sets it, not the call: `.bg-card` and `.bg-background` carry
 *  the plate for what stands on them (`--quiet-fill`, index.css). It was a
 *  prop, and half the sheets left it out, so "New food" was white in
 *  Settings and grey on Food's sheet, and Share was white after a lift and
 *  grey after a run. */
export const QUIET_PLATE =
  "bg-[var(--quiet-fill)] shadow-[var(--quiet-shadow)]";

/** How far a thing gives under a finger, and how fast: a card by 2%, a
 *  pill by 1.5% and a round button by 5%. A big surface moves
 *  less because the same percentage is more pixels on it. */
export const PRESS_CARD =
  "active:scale-[0.98] transition-transform duration-[120ms]";
export const PRESS_BUTTON =
  "motion-safe:active:scale-[0.985] motion-safe:transition-transform motion-safe:duration-150 motion-safe:active:duration-[80ms]";
export const PRESS_ROUND =
  "active:scale-[0.95] transition-transform duration-[120ms]";
/** A card that is a photograph also darkens by 12%: its edge is the
 *  picture's own, so the 2% alone is easy to miss. */
export const PRESS_PHOTO =
  "active:scale-[0.98] active:brightness-[0.88] transition-[transform,scale,filter] duration-[120ms]";

/** One option in a list of choices. Not picked, it is a quiet grey tile;
 *  picked, a white one with a solid line round it, whatever the choice is
 *  about: a sport's tint here said "running" where it meant "chosen". Put
 *  an `OptionMark` inside it.
 *
 *  What it stands on is asked for, with no default: the default was the
 *  white card, so a list on a sheet was grey slabs on the sheet's own grey,
 *  a shade off a switched-off button, while the same list in setup was
 *  white cards. On the page (setup) and on a sheet an option is a white
 *  card before it is picked too; dark keeps its quiet tile on a sheet. */
export function optionTile(
  picked: boolean,
  on: "card" | "page" | "sheet"
): string {
  if (picked) return "border border-primary bg-card ring-1 ring-primary";
  return {
    page: "border border-transparent bg-card surface-flat",
    sheet:
      "border border-transparent bg-card surface-flat dark:bg-muted dark:shadow-none",
    card: "border border-transparent bg-muted",
  }[on];
}

/** A group on a sheet: a sheet stands on the page's own grey, so in light a
 *  group on it is a white card, as it is on a page. The grey box it was
 *  parted from the sheet by 1.06:1. Dark keeps its quiet tile. */
export const SHEET_TILE =
  "bg-card surface-flat dark:bg-muted/50 dark:shadow-none";

const BASE_CLASSES = [
  // layout
  "inline-flex items-center justify-center",
  // shape + typography
  // A full round (owner, 26 December 2026, §14ba). A label that wraps to two
  // lines at larger text keeps it: the ends are half circles at any height.
  "rounded-full font-semibold select-none",
  PRESS_BUTTON,
  // disabled state
  // A plain grey plate with grey words, whatever the variant. At half
  // opacity the filled button came out as the picked chip's own grey, so
  // a button that could not be pressed read as one already chosen. A busy
  // button is not one of these: it keeps its colour under its spinner.
  "disabled:not-aria-busy:bg-foreground/8 disabled:not-aria-busy:text-muted-foreground disabled:not-aria-busy:shadow-none",
  "disabled:cursor-not-allowed disabled:pointer-events-none",
  // focus ring — focus-visible so mouse clicks don't draw the ring
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
].join(" ");

/**
 * Variant → classes. `bg-destructive` and `text-destructive-foreground`
 * resolve via the Sprint 0 @theme tokens; this file is the first
 * downstream consumer of that contract. If those tokens regress, the
 * theme-contract test (src/lib/__tests__/themeContract.test.ts)
 * catches it before this component renders the wrong colour.
 *
 * `primary` and `neutral` are one button: the text colour filled, the
 * page's colour on it (DS10: the chrome is neutral).
 */
/* The sport variants resolve via the --running token (DS1b): bg-running
 * is the full-saturation coral fill; bg-running/10 the 10% tint surface
 * (the prior `${THEME.running}1A` — 1A hex alpha ≈ 10%). The token is
 * theme-invariant — coral is a fixed sport-coding identity, identical in
 * light and dark. */
/** The outline a workout's own buttons keep (Add set, Rest, Effort, Undo,
 *  the rest's, its exercise menu's) and Together's Join challenge, on the owner's choice of 25
 *  December 2026 (DESIGN_DECISIONS §14as, §14au); every other labelled
 *  button has none. Dark has no border: the plate's lit rim is its edge,
 *  and a border under it, even a transparent one, would push that rim a
 *  pixel in. In light the line stands in for the plate's shadow. */
export const SECONDARY_ON_CARD_EDGE =
  "border border-control-edge [--quiet-shadow:0_0_transparent] dark:border-0 dark:[--quiet-shadow:var(--ds-shadow-chip)]";

/** The same outline on one of Together's white cards, filled with the
 *  card's own white: the plate's grey inside a line read as switched off. */
export const SECONDARY_ON_CARD_WHITE = `${SECONDARY_ON_CARD_EDGE} bg-card dark:bg-[var(--quiet-fill)]`;

/** The edge a field takes, and an outline's one meaning: type, or choose,
 *  here (DESIGN_GUIDE §7). `--control-edge` is 3:1 on the card and the
 *  page in light. On dark it is the hairline `.ds-input` rests on: the
 *  muted fill shows the box, and the field's label or figure says what it
 *  is, so no bright outline is drawn. */
export const FIELD_EDGE = "border border-control-edge";

/** A field's keyboard focus, the house outline (2px primary, offset 2).
 *  The global input `:focus` rule clears outlines unlayered, so these
 *  carry `!` to win over it; the border still turns primary beneath. */
export const FIELD_FOCUS_RING =
  "focus:border-primary focus-visible:outline-2! focus-visible:outline-offset-2! focus-visible:outline-primary!";

/* `chip-edge` (DESIGN_GUIDE §14o): the pills whose fill sits close to the
 * surface under them, the muted one and the 10% tints, take a lit edge in
 * the dark theme, where the fill alone measures about 1.1:1 against a
 * card. The filled variants are their own edge, `outline` has a border,
 * and `ghost` is meant to have none. */
/** A screen's one full-width filled button (DS4, DESIGN_GUIDE §14i): white
 *  on dark and ink on light, whatever its domain. The foreground and page
 *  tokens swap with the theme, so one class pair is both. */
const NEUTRAL = "bg-foreground text-background hover:bg-foreground/90";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  // The same button as `neutral`, on purpose: the chrome is neutral
  // (DS10), so the generic filled button has one look under both names.
  primary: NEUTRAL,
  secondary: `${QUIET_PLATE} text-foreground hover:bg-[var(--quiet-hover)]`,
  destructive:
    "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  // 10% red tint + the AA red TEXT step — soft "danger zone" actions that
  // are gated by a confirm step, so a filled red would over-escalate.
  // The label reads at the identity `--destructive` only down to 3.52:1 on
  // a tint over the page background; `--destructive-strong` is the same
  // hue at the lightness AA needs. The TINT stays the identity.
  "destructive-tinted":
    "bg-destructive/10 text-destructive-strong hover:bg-destructive/20 chip-edge",
  // `ghost-word` only names it for `PageShell`: a word with no plate looks
  // indented by its own padding when it ends a header.
  ghost: "ghost-word bg-transparent text-foreground hover:bg-muted",
  // Light has no outlined buttons: a labelled button is told by its fill,
  // so this is the secondary pill there. Dark keeps the hairline.
  outline: `${QUIET_PLATE} text-foreground border border-transparent hover:bg-[var(--quiet-hover)] dark:bg-transparent dark:shadow-none dark:border-border dark:hover:bg-muted`,
  // Filled coral CTA. The fill is --running-fill, NOT the bare identity:
  // the identity is under 4.5:1 with white on it. The identity itself still drives every
  // tint.
  sport: "bg-running-fill text-white hover:bg-running-fill/90",
  // 10% coral tint surface + the AA coral TEXT step — pairs with the
  // standard destructive variant for sport-discipline actions that aren't
  // genuinely destructive. The tint is the identity coral; the label is
  // `--running-strong`, because the identity itself is under 4.5:1 on
  // that tint over the page background (RunDetail / RunSummary render
  // these buttons directly on the canvas, not inside a card).
  "sport-tinted":
    "bg-running/10 text-running-strong hover:bg-running/15 chip-edge",
  // Nutrition domain CTA. Filled uses `--nutrition-fill` under white
  // text, as `sport` uses `--running-fill`; the identity orange is too
  // light for white text. The tinted
  // surface is the identity orange at 10%, with the theme-aware
  // `--nutrition-strong` text step on top.
  nutrition: "bg-nutrition-fill text-white hover:bg-nutrition-fill/90",
  "nutrition-tinted":
    "bg-nutrition/10 text-nutrition-strong hover:bg-nutrition/12 chip-edge",
  // The lifting analogue: a lift's quieter Start (the compact card under
  // Home's hero), so a screen keeps one filled button and the lift keeps
  // its colour. `--lifting-strong` is the AA text step for a 12% tint.
  "lifting-tinted":
    "bg-lifting/10 text-lifting-strong hover:bg-lifting/12 chip-edge",
  neutral: NEUTRAL,
};

/**
 * Size → height + padding + text + icon gap. `md` is the canonical
 * default and meets the 44px touch-target floor without padding tweaks.
 * The side padding is px, as an iOS button's content insets are: the
 * label grows with the phone's text size and the insets do not, which at
 * the largest sizes left "Recalculate" a word too narrow to fit. `lg`
 * keeps room above and below a label that wraps to two lines. `sm` is 36px
 * drawn and 44 to touch: 4px above and below it, as `FilterChip` has.
 */
const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "relative before:absolute before:inset-x-0 before:-inset-y-[4px] before:content-[''] min-h-[36px] px-[12px] text-xs gap-1.5",
  md: "min-h-[44px] px-[16px] text-sm gap-2",
  lg: "min-h-[52px] px-[20px] py-[10px] text-base gap-2",
};

/**
 * Shareable button class string — the single source of truth for the
 * canonical button look (base + variant + size + fullWidth). `Button`
 * consumes it, but it is exported so semantically-correct NON-button
 * controls can wear the same look without re-rendering as a <button>.
 * The motivating case: navigation CTAs must be <Link>/<a> for correct
 * semantics + middle-click/cmd-click, yet still need the variant colour
 * (coral run, orange nutrition) the primitive owns. Before this, such
 * call sites (e.g. EmptyState's href action) copy-pasted the class
 * string AND hardcoded primary-purple — drift on both axes.
 *
 *   <Link to="/run" className={buttonClasses({ variant: "sport" })}>Start</Link>
 *
 * This is NOT a licence to hand-roll buttons: for an actual button use
 * <Button>. Reach for buttonClasses only when the element must be an
 * anchor/Link (navigation) but should look like a button.
 */
export function buttonClasses(opts?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}): string {
  const {
    variant = "primary",
    size = "md",
    fullWidth = false,
    className,
  } = opts ?? {};
  return cn(
    BASE_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth && "w-full",
    className
  );
}
