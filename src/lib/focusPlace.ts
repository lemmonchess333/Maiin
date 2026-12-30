/**
 * Where focus is, and where it goes back to. VoiceOver and a keyboard both
 * follow focus, so a sheet or dialog takes it in as it opens and gives it
 * back as it closes, and a page that opens takes it to its heading
 * (`RouteFocus`).
 *
 * A finger's tap on an iPhone focuses nothing, and the ring shows on
 * whatever a script then focuses. So a control gets focus back only if it
 * had it; anyone else goes to a heading or a sheet's name, which draw no
 * ring (index.css).
 */
import { bringsKeyboard } from "@/hooks/useOnScreenKeyboard";

const CONTROL =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const HEADING = "h1, h2, h3, h4, [role=heading]";
const PAGE_HEADING = 'h1, [role="heading"][aria-level="1"]';
/** A sheet on its way out still holds the focus it had (BottomSheet). */
const LEAVING_SHEET = '[data-vaul-drawer][data-state="closed"]';
/** How many controls either side stand in for one that has gone. */
const NEAR = 8;

export interface FocusPlace {
  /** What had focus, then what can stand in for it, nearest first. */
  to: HTMLElement[];
  /** The same without the neighbours: what had focus, and what opened each
   *  overlay it was in. */
  was: HTMLElement[];
  /** The overlay it was in. */
  overlay: HTMLElement | null;
  /** The page it was on. */
  path: string;
  /** Whether the person had just touched the screen or a key. */
  pressed: boolean;
}

/** What had focus as each open overlay came up, by its panel. */
const behind = new WeakMap<Element, FocusPlace>();

/** Keep `place` with the overlay opened from it, so that one opened from
 *  inside this one, as it closes, still finds the way back to the page. */
export function rememberPlace(overlay: Element, place: FocusPlace): void {
  behind.set(overlay, place);
}

/** The open overlay `el` is in, if any. */
export function overlayAround(el: Element | null): HTMLElement | null {
  for (let at = el; at; at = at.parentElement)
    if (at instanceof HTMLElement && behind.has(at)) return at;
  return null;
}

/** Whether something opened over `el` has focus: Escape is that one's. */
export function isCovered(el: Element | null): boolean {
  const over = overlayAround(document.activeElement);
  return over !== null && !over.contains(el);
}

/** An overlay's name: the heading it is labelled by, or its first. */
function nameOf(overlay: HTMLElement): HTMLElement {
  const label = overlay.getAttribute("aria-labelledby");
  const named = label ? document.getElementById(label) : null;
  if (named?.matches(HEADING)) return named;
  return overlay.querySelector<HTMLElement>(HEADING) ?? overlay;
}

/** The controls Tab stops at in `within`, in order. */
export function tabStops(within: Element): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>(CONTROL)].filter(
    (control) => control.tabIndex >= 0 && isShown(control)
  );
}

/** The controls after `el`, then those before it: where a deleted row's
 *  neighbour is. No text field, which would bring the keyboard up. */
function nearestTo(el: HTMLElement, within: Element | null): HTMLElement[] {
  const all = within ? tabStops(within) : [];
  const at = all.indexOf(el);
  if (at < 0) return [];
  return [
    ...all.slice(at + 1, at + 1 + NEAR),
    ...all.slice(Math.max(0, at - NEAR), at).reverse(),
  ].filter((control) => !bringsKeyboard(control));
}

/** What last had focus, until the person touches something else. */
let last: WeakRef<Element> | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof Element) last = new WeakRef(target);
    },
    true
  );
  document.addEventListener(
    "pointerdown",
    ({ target }) => {
      if (!last?.deref()?.contains(target as Node)) last = null;
    },
    true
  );
}

/** What has focus, or the button that lost it by going busy as it was
 *  pressed: "Weigh in" reads first, then opens its sheet. */
function heldOrBusy(): Element | null {
  const active = document.activeElement;
  if (active && active !== document.body) return active;
  const pressed = last?.deref();
  return pressed && isShown(pressed) && !bringsKeyboard(pressed)
    ? pressed
    : active;
}

/** What has focus now. Read it before anything opening takes focus. */
export function focusPlace(): FocusPlace {
  const active = heldOrBusy();
  const overlay = overlayAround(active);
  const place: FocusPlace = {
    to: [],
    was: [],
    overlay,
    path: window.location.pathname,
    // Absent before iOS 16.4: taken as pressed, which most openings are.
    pressed: navigator.userActivation?.isActive ?? true,
  };
  if (!(active instanceof HTMLElement) || active === document.body)
    return place;
  if (active.matches(`${CONTROL}, ${HEADING}, :disabled`)) {
    place.was.push(active);
    place.to.push(active);
    if (active.matches(CONTROL) && !bringsKeyboard(active))
      place.to.push(...nearestTo(active, overlay ?? active.closest("main")));
  }
  if (overlay) {
    const under = behind.get(overlay)!;
    place.was.push(...under.was);
    place.to.push(nameOf(overlay), ...under.to);
  }
  return place;
}

/** Whether `el` is on show: a tab kept for later is in the document,
 *  hidden, and so is a sheet for the length of its way out. */
function isShown(el: Element): boolean {
  if (!el.isConnected || el.closest('[style*="display: none"]')) return false;
  return el.checkVisibility?.() ?? true;
}

/** Focus `el`, scrolling nothing. False if it would not take it. */
export function takesFocus(el: HTMLElement): boolean {
  if (!isShown(el)) return false;
  if (!el.hasAttribute("tabindex") && !el.matches(CONTROL)) el.tabIndex = -1;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

/** The element that has focus, or null when it has fallen to the page or
 *  is in something that has gone. */
export function heldFocus(): Element | null {
  const active = document.activeElement;
  if (!active || active === document.body || !isShown(active)) return null;
  return active.closest(LEAVING_SHEET) ? null : active;
}

/** Whether a sheet is still on its way out: the page under it is hidden
 *  from a screen reader until it has gone. */
export function sheetLeaving(): boolean {
  return document.querySelector(LEAVING_SHEET) !== null;
}

/** The page itself, without the bars round it (index.html's skip link). */
export function pageOnShow(): Element {
  return document.getElementById("main-content") ?? document.body;
}

/** Focus the heading of the page on show. False while it has none. */
export function focusPageHeading(): boolean {
  return [...pageOnShow().querySelectorAll<HTMLElement>(PAGE_HEADING)].some(
    takesFocus
  );
}

/** Focus the overlay's name, so that is what VoiceOver reads first. It is
 *  no field, so no keyboard comes up. */
export function focusOverlayName(overlay: HTMLElement): void {
  if (!takesFocus(nameOf(overlay))) takesFocus(overlay);
}

/**
 * Give focus back as `leaving` closes, unless something else has it.
 *
 * `toField` is for a question asked over what was being typed: "Edit" goes
 * back to the figure. A sheet leaves the field alone, since the tap that
 * opened it was on something else, and the keyboard would come up over
 * what the sheet had just done.
 */
export function giveFocusBack(
  place: FocusPlace,
  leaving: Element,
  { toField = false } = {}
): void {
  const held = heldFocus();
  if (held && !leaving.contains(held)) return;
  // It closed by going to another page, whose heading takes focus.
  if (place.path !== window.location.pathname) return;
  if (place.to.some((el) => (toField || !bringsKeyboard(el)) && takesFocus(el)))
    return;
  // A finger's tap opened it: nothing had focus, so there is none to give.
  if (place.to.length === 0 && place.pressed) return;
  focusPageHeading();
}
