import { useEffect } from "react";

/** Past the page's own arrival, whose frames the parsing would share. */
const AFTER_MS = 1200;

/**
 * Fetches the code of the sheets a screen can open once the screen has
 * settled, so the first tap opens one instead of waiting on its download.
 * One after another, not together. A plain wait, as iOS's WebKit has no
 * `requestIdleCallback`. A piece that fails says nothing: the tap asks for
 * it again.
 *
 * `loaders` is a constant outside the component. `ready` false holds the
 * work back while the sheets cannot be opened.
 */
export function useLoadAhead(
  loaders: readonly (() => Promise<unknown>)[],
  ready = true
): void {
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    const timer = window.setTimeout(async () => {
      for (const load of loaders) {
        if (gone) return;
        await load().catch(() => {});
      }
    }, AFTER_MS);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [loaders, ready]);
}
