import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

// Account-scoped per-tab vertical scroll offsets (in memory only, never persisted).
const tabScrollPositions = new Map<string, number>();
const MAX_ENTRIES = 20;

/** Routes that own their own row-relative scroll restoration. */
const SELF_MANAGED_ROUTES = new Set(["/history/sessions", "/training-history"]);

/** Max animation frames to retry restoring a non-zero offset while cached data paints. */
const MAX_RESTORE_FRAMES = 5;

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
  tabRoutes: readonly string[]
): void {
  const prevPathRef = useRef<string | null>(null);
  const tabRoutesKey = tabRoutes.join("\0");
  const tabSet = useMemo(
    () => new Set(tabRoutesKey ? tabRoutesKey.split("\0") : []),
    [tabRoutesKey]
  );

  // Track live scroll offset on primary tabs so retaps to top and mid-scroll
  // departures always capture the exact offset.
  useEffect(() => {
    if (!tabSet.has(pathname)) return;
    const onScroll = () => {
      recordScroll(uid, pathname, window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, [uid, pathname, tabSet]);

  useLayoutEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = pathname;

    // Initial mount: never fight the browser's own entry position.
    if (prevPath === null || prevPath === pathname) return;

    // Persist the departing primary tab's latest position before moving.
    if (tabSet.has(prevPath)) {
      recordScroll(uid, prevPath, window.scrollY);
    }

    // Leave routes with custom row-relative restoration alone.
    if (SELF_MANAGED_ROUTES.has(pathname)) return;

    const targetY = tabSet.has(pathname)
      ? (tabScrollPositions.get(keyFor(uid, pathname)) ?? 0)
      : 0;

    if (targetY <= 0) {
      if (window.scrollY > 0) {
        try {
          window.scrollTo({ top: 0, behavior: "instant" });
        } catch {
          window.scrollTo(0, 0);
        }
      }
      return;
    }

    let cancelled = false;
    let frameId = 0;
    let attempts = 0;

    const cancelOnUserGesture = () => {
      cancelled = true;
      if (frameId) cancelAnimationFrame(frameId);
    };
    window.addEventListener("touchstart", cancelOnUserGesture, {
      passive: true,
      once: true,
    });
    window.addEventListener("wheel", cancelOnUserGesture, {
      passive: true,
      once: true,
    });

    const apply = () => {
      if (cancelled) return;
      try {
        window.scrollTo({ top: targetY, behavior: "instant" });
      } catch {
        window.scrollTo(0, targetY);
      }
      attempts += 1;
      if (
        Math.abs(window.scrollY - targetY) > 2 &&
        attempts < MAX_RESTORE_FRAMES
      ) {
        frameId = requestAnimationFrame(apply);
      }
    };

    frameId = requestAnimationFrame(apply);
    return () => {
      cancelled = true;
      if (frameId) cancelAnimationFrame(frameId);
      window.removeEventListener("touchstart", cancelOnUserGesture);
      window.removeEventListener("wheel", cancelOnUserGesture);
    };
  }, [uid, pathname, tabSet]);
}
