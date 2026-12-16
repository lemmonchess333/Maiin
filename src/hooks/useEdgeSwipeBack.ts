import { useCallback, useContext, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { BackDismissContext } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { isNativePlatform } from "@/lib/platform";

/**
 * Left-edge swipe-back gesture for pushed sub-pages in the native iOS app.
 *
 * Capacitor's WKWebView does not perform native swipe-back across SPA
 * BrowserRouter routes, leaving iPhone users with no edge-swipe navigation on
 * Settings, RunDetail, ExerciseHistory, UserProfile, and other detail screens.
 *
 * Web Safari already handles left-edge back gestures natively, so this hook
 * activates only on native builds (unless `forceEnable` is set in tests) to
 * avoid double-navigating back two pages on mobile web.
 *
 * Conflict avoidance:
 *  - Active only on pushed routes (excluded on primary tab roots and on
 *    active full-screen flows such as live runs, circuits, onboarding, and
 *    upgrade/paywall decision screens).
 *  - Respects `BackDismissContext` first: if a sheet, dialog, or active-session
 *    confirm is open, the edge swipe hands off to `dispatchBack()` instead of
 *    navigating underneath it.
 *  - Ignores touches from React portals, multi-touch, `[data-no-edge-back]`,
 *    and active full-screen workout overlays (`[data-workout-active]`).
 */
const LEFT_EDGE_PX = 28;
const MIN_DISTANCE_PX = 64;
const FLICK_DISTANCE_PX = 32;
const FLICK_VELOCITY = 0.45; // px per ms
const DIR_RATIO = 1.5;

const BLOCKED_PREFIXES = [
  "/run",
  "/circuit",
  "/onboarding",
  "/auth",
  "/trial-offer",
  "/upgrade",
];

function isBlockedRoute(
  pathname: string,
  rootRoutes: readonly string[]
): boolean {
  if (rootRoutes.includes(pathname)) return true;
  return BLOCKED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

interface EdgeStart {
  x: number;
  y: number;
  t: number;
  ignore: boolean;
}

export function useEdgeSwipeBack({
  pathname,
  rootRoutes,
  forceEnable = false,
}: {
  pathname: string;
  rootRoutes: readonly string[];
  /** Test seam so jsdom suites can exercise gesture math without mocking native. */
  forceEnable?: boolean;
}) {
  const navigate = useNavigate();
  const backDismiss = useContext(BackDismissContext);
  const start = useRef<EdgeStart | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if ((!forceEnable && !isNativePlatform()) || e.touches.length !== 1) {
        start.current = { x: 0, y: 0, t: 0, ignore: true };
        return;
      }
      if (isBlockedRoute(pathname, rootRoutes)) {
        start.current = { x: 0, y: 0, t: 0, ignore: true };
        return;
      }
      const t = e.touches[0];
      const host = e.currentTarget as unknown as Node | null;
      const fromPortal =
        !!host &&
        typeof host.contains === "function" &&
        typeof Node !== "undefined" &&
        e.target instanceof Node &&
        !host.contains(e.target);
      const targetEl = e.target as HTMLElement | null;
      const blockedTarget = Boolean(
        targetEl?.closest?.("[data-no-edge-back],[data-swipe-card]")
      );
      const workoutActive =
        typeof document !== "undefined" &&
        document.querySelector("[data-workout-dock],[data-workout-active]") !==
          null;

      const ignore =
        fromPortal ||
        blockedTarget ||
        workoutActive ||
        t.clientX > LEFT_EDGE_PX;

      start.current = {
        x: t.clientX,
        y: t.clientY,
        t: performance.now(),
        ignore,
      };
    },
    [pathname, rootRoutes, forceEnable]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const s = start.current;
      start.current = null;
      if (!s || s.ignore) return;
      if (isBlockedRoute(pathname, rootRoutes)) return;

      const ct = e.changedTouches[0];
      if (!ct) return;
      const dx = ct.clientX - s.x;
      const dy = ct.clientY - s.y;
      const dt = performance.now() - s.t || 1;

      // Must be a right-ward horizontal drag/flick from the left edge.
      if (dx <= 0 || Math.abs(dx) <= Math.abs(dy) * DIR_RATIO) return;
      const farEnough = dx > MIN_DISTANCE_PX;
      const flick = dx > FLICK_DISTANCE_PX && dx / dt > FLICK_VELOCITY;
      if (!farEnough && !flick) return;

      haptic("light");
      if (backDismiss?.dispatchBack()) return;
      navigate(-1);
    },
    [pathname, rootRoutes, backDismiss, navigate]
  );

  return { onTouchStart, onTouchEnd };
}
