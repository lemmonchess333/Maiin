import { useLayoutEffect, type RefObject } from "react";

/** About the status bar's height, px: with less of the photograph than this
 *  left on screen, the page is what is under the clock. */
const STATUS_BAR = 56;

/**
 * `usePhotoCover`'s mark for a photograph at the top of a page that scrolls
 * inside itself (setup's plan reveal): `data-cover` on <html> is `top` with
 * the photograph at its top, `under` once it has moved, and gone when the
 * photograph has. The phone's clock takes its colour from it
 * (`systemChrome.ts`), and so does the band the page passes under
 * (`.reveal-clock`).
 */
export function useScrollerCover(
  scroller: RefObject<HTMLElement | null>,
  photo: RefObject<HTMLElement | null>,
  active: boolean
): void {
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!active || !box) return;
    const root = document.documentElement;
    const mark = () => {
      const height = photo.current?.offsetHeight ?? 0;
      if (height > 0 && box.scrollTop >= height - STATUS_BAR)
        delete root.dataset.cover;
      else root.dataset.cover = box.scrollTop > 4 ? "under" : "top";
    };
    mark();
    box.addEventListener("scroll", mark, { passive: true });
    return () => {
      box.removeEventListener("scroll", mark);
      delete root.dataset.cover;
    };
  }, [scroller, photo, active]);
}
