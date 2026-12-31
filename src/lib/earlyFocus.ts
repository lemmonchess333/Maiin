/**
 * What `RouteFocus` missed. Its code comes just after the first screen's,
 * so a link pressed in that moment changed the page before it was there:
 * focus fell to the document, and VoiceOver read on from the top. The page
 * the app opened on, and what had focus, are kept here until it has come.
 */
interface EarlyFocus {
  path: string;
  held: HTMLElement | null;
}

let early: EarlyFocus | null = null;

/** Keep `path` and what takes focus, until the returned function is called. */
export function watchEarlyFocus(path: string): () => void {
  const now: EarlyFocus = { path, held: null };
  early = now;
  const onFocus = ({ target }: FocusEvent) => {
    if (target instanceof HTMLElement) now.held = target;
  };
  document.addEventListener("focusin", onFocus, true);
  return () => {
    document.removeEventListener("focusin", onFocus, true);
    if (early === now) early = null;
  };
}

/** What was kept, or null once `RouteFocus` is there to see for itself. */
export const earlyFocus = (): EarlyFocus | null => early;
