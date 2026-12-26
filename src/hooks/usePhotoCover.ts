import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";

/** Below this the photograph runs to the screen's edges; from it, the hero
 *  is a card in its column (`.photo-hero`, styles/components.css). */
const WIDE = "(min-width: 768px)";

/** Whether a daylight photograph is behind the header (`data-cover-tone` on
 *  <html>), so the header's words are the light page's own. Read by
 *  `PageShell`; the hero sets it before the first paint. */
export function useDaylightCover(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const observer = new MutationObserver(changed);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-cover-tone"],
      });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset.coverTone === "light"
  );
}

/** About the status bar's height, px: with less of the photograph than
 *  this left on screen, the page is what is under the clock. */
const STATUS_BAR = 56;

const wideQuery = () =>
  typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;

/** Whether the photograph is a card in its column rather than the top of
 *  the screen. */
export function usePhotoIsCard(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = wideQuery();
      query?.addEventListener?.("change", changed);
      return () => query?.removeEventListener?.("change", changed);
    },
    () => wideQuery()?.matches ?? false
  );
}

/**
 * Runs a hero's photograph up behind the page's header and out to the
 * screen's edges.
 *
 * How far that is depends on the status bar, the header (which wraps at
 * large text) and anything between the two, so it is measured, before the
 * first paint, and written on the hero as `--cover-top`, `--cover-left` and
 * `--cover-right`. `--cover-words` is the height of the words (`words`)
 * and what is under them, which the shade behind them is as tall as.
 *
 * While the photograph is under the status bar, `data-cover` on <html>
 * says so: `top` with the page at its top, `under` once it has scrolled.
 * The cover over the status bar (`.ds-safe-top-occluder`) and its text
 * colour (`systemChrome.ts`) both follow it. A tab kept mounted out of
 * sight cleans its effects up, so the mark leaves with the page.
 *
 * `daylight`: the photograph is a bright one, so the header and the status
 * bar's text over it are dark (`data-cover-tone`).
 *
 * `card`: the photograph is a card down the page (Train's), so it stays in
 * its box, never reaches the status bar, and only its words are measured.
 */
export function usePhotoCover(
  ref: RefObject<HTMLElement | null>,
  words: RefObject<HTMLElement | null>,
  card = false,
  daylight = false
): void {
  useLayoutEffect(() => {
    if (card || !daylight) return;
    const root = document.documentElement;
    root.dataset.coverTone = "light";
    return () => {
      delete root.dataset.coverTone;
    };
  }, [card, daylight]);

  useLayoutEffect(() => {
    const hero = ref.current;
    if (!hero) return;
    const root = document.documentElement;
    const wide = wideQuery();
    let foot = 0;

    const mark = () => {
      if (card) return;
      const next =
        foot <= 0 || window.scrollY >= foot
          ? null
          : window.scrollY > 4
            ? "under"
            : "top";
      if (next === null) delete root.dataset.cover;
      else if (root.dataset.cover !== next) root.dataset.cover = next;
    };

    const measure = () => {
      const box = hero.getBoundingClientRect();
      if (box.width === 0) return;
      const full = !card && !wide?.matches;
      const set = (name: string, px: number) =>
        hero.style.setProperty(name, `${full ? Math.max(0, px) : 0}px`);
      set("--cover-top", box.top + window.scrollY);
      set("--cover-left", box.left);
      set("--cover-right", root.clientWidth - box.right);
      const last = hero.getBoundingClientRect();
      if (words.current)
        hero.style.setProperty(
          "--cover-words",
          `${last.bottom - words.current.getBoundingClientRect().top}px`
        );
      /* The status bar is over the photograph until its foot reaches it. */
      foot = full ? last.bottom + window.scrollY - STATUS_BAR : 0;
      mark();
    };

    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(hero);
    if (words.current) observer?.observe(words.current);
    const page = hero.closest("main");
    if (page) observer?.observe(page);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", mark, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", mark);
      if (!card) delete root.dataset.cover;
    };
  }, [ref, words, card]);
}
