import { useLayoutEffect, useMemo, useRef } from "react";

// Account-scoped per-tab vertical scroll offsets (in memory only, never persisted).
const tabScrollPositions = new Map<string, number>();
const MAX_ENTRIES = 20;

/** Routes that own their own row-relative scroll restoration. */
const SELF_MANAGED_ROUTES = new Set(["/history/sessions", "/training-history"]);

/** Stop following layout changes even if a list is permanently shorter. */
const RESTORE_WINDOW_MS = 2000;
const INTERRUPTS = ["pointerdown", "touchstart", "wheel", "keydown"] as const;

function keyFor(uid: string | null | undefined, route: string): string {
  return `${uid ?? ""}:${route}`;
}

function recordScroll(
  uid: string | null | undefined,
  route: string,
  y: number
) {
  const key = keyFor(uid, route);
  const clamped = Math.max(0, Math.round(y));
  tabScrollPositions.delete(key);
  tabScrollPositions.set(key, clamped);
  if (tabScrollPositions.size > MAX_ENTRIES) {
    const oldest = tabScrollPositions.keys().next().value;
    if (oldest !== undefined) tabScrollPositions.delete(oldest);
  }
}

/** Test-only helper to clear stored tab scroll offsets between cases. */
export function resetTabScrollPositions(): void {
  tabScrollPositions.clear();
}

/**
 * Remembers each primary tab's vertical scroll position while browsing and
 * restores it cleanly when switching back, while scrolling fresh tabs and
 * drill-in routes to the top when leaving a scrolled page.
 *
 * Avoids calling `window.scrollTo` when the target offset is already 0 and the
 * viewport is at 0, so fresh tab switches incur zero extra layout work.
 */
export function useTabScrollRestore(
  uid: string | null | undefined,
  pathname: string,
  tabRoutes: readonly string[],
  navigationType: "POP" | "PUSH" | "REPLACE" = "PUSH"
): void {
  const previous = useRef<{ uid: typeof uid; pathname: string } | null>(null);
  const tabRoutesKey = tabRoutes.join("\0");
  const tabSet = useMemo(
    () => new Set(tabRoutesKey ? tabRoutesKey.split("\0") : []),
    [tabRoutesKey]
  );

  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = { uid, pathname };
    if (SELF_MANAGED_ROUTES.has(pathname)) return;

    // The outgoing DOM may already be hidden and the viewport clamped by the
    // time this runs. Save from scroll events, never by measuring on departure.
    const saved = tabScrollPositions.get(keyFor(uid, pathname)) ?? 0;
    const restore = tabSet.has(pathname) || navigationType === "POP";
    const target = restore ? saved : 0;
    const samePage = from?.uid === uid && from?.pathname === pathname;
    let waiting = false;
    const remember = () => {
      if (!waiting) recordScroll(uid, pathname, window.scrollY);
    };
    window.addEventListener("scroll", remember, { passive: true });
    const detach = () => window.removeEventListener("scroll", remember);
    if (samePage || (!from && !target)) return detach;

    // Settle a warm tab before paint. A PUSH to a fresh detail also clears
    // any older POP position even if the viewport was already at the top.
    if (!restore && saved) recordScroll(uid, pathname, 0);
    const apply = () => {
      if (window.scrollY === target) return;
      try {
        window.scrollTo({ top: target, behavior: "instant" });
      } catch {
        window.scrollTo(0, target);
      }
    };
    apply();
    if (
      !target ||
      Math.abs(window.scrollY - target) <= 2 ||
      typeof ResizeObserver === "undefined"
    )
      return detach;

    // A lazy page may need much longer than a few frames. Retry only when
    // the document grows, and never pull the reader away from a new gesture.
    waiting = true;
    const observer = new ResizeObserver(() => {
      if (!waiting) return;
      apply();
      if (Math.abs(window.scrollY - target) <= 2) stop();
    });
    const settleHere = () => {
      stop();
      remember();
    };
    const stop = () => {
      if (!waiting) return;
      waiting = false;
      observer.disconnect();
      window.clearTimeout(timeout);
      for (const event of INTERRUPTS)
        window.removeEventListener(event, settleHere, true);
    };
    const timeout = window.setTimeout(settleHere, RESTORE_WINDOW_MS);
    for (const event of INTERRUPTS) {
      window.addEventListener(event, settleHere, {
        capture: true,
        passive: true,
      });
    }
    observer.observe(document.body);
    return () => {
      stop();
      detach();
    };
  }, [uid, pathname, tabSet, navigationType]);
}
