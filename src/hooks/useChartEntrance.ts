import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  ChartEntranceContext,
  hasChartMarks,
  playChartEntrance,
} from "@/lib/chartEntrance";

/** A chart this close under the screen's edge starts as it scrolls in, so
 *  its first visible frame is already the entrance's (a Tropos heuristic). */
const AHEAD_PX = 48;
/** How long to wait for a chart to draw its marks (Recharts draws once its
 *  container is measured) before giving up and leaving it as drawn. */
const MARKS_WAIT_MS = 2000;

function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const h = window.innerHeight || document.documentElement.clientHeight;
  return r.bottom > 0 && r.top < h + AHEAD_PX;
}

/**
 * Brings a chart in once per visit (owner, 29 November 2026): attach the
 * returned ref to the element holding the chart's drawing, and its bars
 * rise, its lines draw and its horizontal bars fill (`playChartEntrance`
 * sets how).
 *
 * - **Once.** The first time the chart is `ready` (it has data to draw)
 *   and on the screen. `id` names it on its page, so it must be the
 *   page's only chart by that name. A re-render, a data refresh, a range or metric
 *   switch just redraws it; inside a `ChartEntranceScope` (a page), a
 *   chart named `id` that has come in once does not come in again when a
 *   view switch brings it back. Leaving the page and coming back is a new
 *   visit.
 * - **When it is seen.** A chart below the screen waits until it scrolls
 *   into view, so its entrance is not spent where nobody sees it.
 * - **Never under Reduce Motion**: the chart is drawn as it stands. Nor
 *   where the Web Animations API is missing (jsdom), which keeps tests on
 *   the drawn state.
 */
export function useChartEntrance<T extends Element>(
  id: string,
  { ready = true, delay = 0 }: { ready?: boolean; delay?: number } = {}
) {
  const ref = useRef<T>(null);
  const scope = useContext(ChartEntranceContext);
  const reduced = useReducedMotion();
  /** Played, or settled as never to play: nothing more to do. */
  const done = useRef(false);
  /** Stops a wait in progress (for the screen, or for the marks). */
  const waiting = useRef<(() => void) | null>(null);

  // Every commit until it is settled: the element it is attached to may
  // only mount once the chart has enough to draw.
  useLayoutEffect(() => {
    if (done.current || waiting.current || !ready) return;
    const root = ref.current;
    if (!root) return;
    if (reduced || typeof root.animate !== "function" || scope?.has(id)) {
      done.current = true;
      return;
    }

    let io: IntersectionObserver | null = null;
    let mo: MutationObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      io?.disconnect();
      mo?.disconnect();
      if (timer !== null) clearTimeout(timer);
      io = mo = timer = null;
      waiting.current = null;
    };
    waiting.current = stop;

    const tryPlay = () => {
      if (!hasChartMarks(root)) return false;
      done.current = true;
      // A view switch that brings the chart back within this visit finds
      // it here and draws it as it stands.
      scope?.add(id);
      playChartEntrance(root, delay);
      return true;
    };
    const begin = () => {
      if (tryPlay() || typeof MutationObserver === "undefined") {
        stop();
        return;
      }
      // Recharts draws its marks a commit later, once its container is
      // measured. A MutationObserver answers before that commit paints,
      // so the marks never show a frame before they come in.
      mo = new MutationObserver(() => {
        if (tryPlay()) stop();
      });
      mo.observe(root, { childList: true, subtree: true });
      timer = setTimeout(() => {
        // Nothing to draw after all: it stands as it is.
        done.current = true;
        stop();
      }, MARKS_WAIT_MS);
    };

    if (typeof IntersectionObserver === "undefined" || onScreen(root)) {
      begin();
      return;
    }
    io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io?.disconnect();
        io = null;
        begin();
      },
      { rootMargin: `0px 0px ${AHEAD_PX}px 0px` }
    );
    io.observe(root);
  });

  // An unmount stops a wait. (StrictMode's rehearsal unmounts and mounts
  // again: the commit after starts the wait afresh.)
  useEffect(() => () => waiting.current?.(), []);

  return ref;
}
