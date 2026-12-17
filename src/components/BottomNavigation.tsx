import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import type { TabIcon } from "@/components/icons/TabIcons";
import { activeTabForPath } from "@/lib/activeTab";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { preloadTab } from "@/lib/preloadTab";
import { markTabSwitchStart } from "@/lib/perfTelemetry";
import { lazyRetry } from "@/lib/lazyRetry";

/** Lazy-loaded ONLY on Chromium (where `backdrop-filter: url(#svg)` works);
 *  keeps iOS WKWebView / Safari / Layout cold-start bundle completely untouched. */
const LiquidGlassDefs = lazyRetry(() => import("@/components/LiquidGlassDefs"));

function detectChromiumBackdropSvg(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (!/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent)) return false;
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("backdrop-filter", "url(#x)")
  );
}

interface BottomNavigationProps {
  tabs: readonly { to: string; icon: TabIcon; label: string }[];
  pathname: string;
  search?: string;
  from?: string | null;
  /** The notification tray holds something unread: someone's props, a
   *  comment, a follow request (App1 Q34). A dot on Social, and the tab's
   *  name says so. It clears when the tray is opened, not on this tab. */
  socialNewActivity: boolean;
  /** Hide the floating mobile tab capsule on pushed 2-deep detail/settings
   *  routes while keeping the desktop left sidebar intact. */
  mobileHidden?: boolean;
}

/** What the Social tab's name adds while its dot shows: "Social, new
 *  activity". The dot is drawn for sight; this is the same news for
 *  VoiceOver (DESIGN_GUIDE §10). */
export const SOCIAL_NEW_ACTIVITY = "new activity";

/** Horizontal movement (px) before a touch/pointer drag enters Liquid Glass
 *  thumb-scrub mode, leaving normal taps handled natively by `<Link>`. */
const SCRUB_THRESHOLD_PX = 8;

/** Harmonic spring constants for the liquid droplet (position + press bloom). */
const SPRING_GLIDE_K = 360;
const SPRING_GLIDE_D = 23;
const SPRING_SCRUB_K = 680;
const SPRING_SCRUB_D = 34;
const SPRING_PRESS_K = 420;
const SPRING_PRESS_D = 28;

/** Clamp a drag offset to `[0, max]` with soft rubber-band past either end. */
function rubberClamp(val: number, max: number): number {
  if (val < 0) return val * 0.22;
  if (val > max) return max + (val - max) * 0.22;
  return val;
}

/** Web navigation surface. Layout owns routes and data; a future native
 * bar can replace this renderer without changing page content or queries.
 * Styled after Apple iOS 26 Liquid Glass: Snell's-law optical refraction
 * (Chromium) + multi-layer Fresnel crystal rims (all engines), 120fps
 * velocity-deforming spring droplet, proximity icon lensing, live edge
 * caustic spill, and thumb drag-to-scrub. */
export default function BottomNavigation({
  tabs,
  pathname,
  search,
  from,
  socialNewActivity,
  mobileHidden = false,
}: BottomNavigationProps) {
  const navigate = useNavigate();
  const activeTab = activeTabForPath(pathname, { search, from });
  const activeIndex = tabs.findIndex((t) => t.to === activeTab);
  const prefersReducedMotion = useReducedMotion();

  const capsuleRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const glyphRefs = useRef<(HTMLDivElement | null)[]>([]);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    rect: DOMRect;
    active: boolean;
    hovered: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const prevActiveRef = useRef(activeIndex);

  const [isPressed, setIsPressed] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

  const [canRefract] = useState(() => detectChromiumBackdropSvg());
  const [refractReady, setRefractReady] = useState(false);
  const handleRefractReady = useCallback(() => setRefractReady(true), []);

  const initialX = activeIndex >= 0 ? activeIndex : 0;
  const simRef = useRef({
    x: initialX,
    targetX: initialX,
    vx: 0,
    press: 0,
    targetPress: 0,
    vPress: 0,
    scrubbing: false,
    visible: activeIndex >= 0,
    rafId: null as number | null,
    lastTs: 0,
  });

  /** Paint current spring state straight onto compositor refs (0 React re-renders). */
  const paintPhysics = useCallback(() => {
    const sim = simRef.current;
    const count = tabs.length;
    if (count === 0) return;

    const lens = lensRef.current;
    if (lens) {
      const speed = prefersReducedMotion ? 0 : Math.min(Math.abs(sim.vx), 24);
      const velStretch = 1 + Math.min(0.18, speed * 0.011);
      const velSquash = 1 / Math.sqrt(velStretch);
      const pressBoost = prefersReducedMotion ? 0 : sim.press;
      const sx = (1 + pressBoost * 0.055) * velStretch;
      const sy = (1 + pressBoost * 0.085) * velSquash;
      const pct = Number((sim.x * 100).toFixed(2));
      const atRestScale =
        Math.abs(sx - 1) < 0.0015 && Math.abs(sy - 1) < 0.0015;
      lens.style.transform = atRestScale
        ? `translate3d(${pct}%, 0, 0)`
        : `translate3d(${pct}%, 0, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

      const normVx = prefersReducedMotion
        ? 0
        : Math.max(-1, Math.min(1, sim.vx / 14));
      lens.style.setProperty("--lens-vx", normVx.toFixed(3));
    }

    const capsule = capsuleRef.current;
    if (capsule) {
      const centerPct = ((sim.x + 0.5) / count) * 100;
      capsule.style.setProperty("--lens-x-pct", `${centerPct.toFixed(2)}%`);
    }

    for (let i = 0; i < count; i++) {
      const el = glyphRefs.current[i];
      if (!el) continue;
      if (!sim.visible || prefersReducedMotion) {
        el.style.setProperty("--lens-prox", "0");
        continue;
      }
      const d = Math.abs(sim.x - i);
      const prox = Math.exp(-d * d * 4.5);
      el.style.setProperty("--lens-prox", prox < 0.005 ? "0" : prox.toFixed(3));
    }
  }, [prefersReducedMotion, tabs.length]);

  /** Step harmonic springs until settled, then auto-sleep (0 idle CPU). */
  const startSpring = useCallback(() => {
    const sim = simRef.current;
    if (prefersReducedMotion) {
      sim.x = sim.targetX;
      sim.vx = 0;
      sim.press = sim.targetPress;
      sim.vPress = 0;
      paintPhysics();
      return;
    }
    if (sim.rafId !== null) return;
    sim.lastTs = performance.now();

    const tick = (now: number) => {
      const s = simRef.current;
      const dt = Math.min(0.032, Math.max(0.001, (now - s.lastTs) / 1000));
      s.lastTs = now;

      const k = s.scrubbing ? SPRING_SCRUB_K : SPRING_GLIDE_K;
      const d = s.scrubbing ? SPRING_SCRUB_D : SPRING_GLIDE_D;
      const ax = (s.targetX - s.x) * k - s.vx * d;
      s.vx += ax * dt;
      s.x += s.vx * dt;

      const ap =
        (s.targetPress - s.press) * SPRING_PRESS_K - s.vPress * SPRING_PRESS_D;
      s.vPress += ap * dt;
      s.press += s.vPress * dt;

      const xSettled =
        Math.abs(s.targetX - s.x) < 0.0012 && Math.abs(s.vx) < 0.008;
      const pSettled =
        Math.abs(s.targetPress - s.press) < 0.002 && Math.abs(s.vPress) < 0.01;

      if (xSettled && pSettled && !s.scrubbing) {
        s.x = s.targetX;
        s.vx = 0;
        s.press = s.targetPress;
        s.vPress = 0;
        s.rafId = null;
        paintPhysics();
        return;
      }

      paintPhysics();
      s.rafId = window.requestAnimationFrame(tick);
    };

    sim.rafId = window.requestAnimationFrame(tick);
  }, [paintPhysics, prefersReducedMotion]);

  // Sync lens geometry before first paint and whenever route/visibility changes.
  useLayoutEffect(() => {
    const sim = simRef.current;
    const prev = prevActiveRef.current;
    prevActiveRef.current = activeIndex;
    sim.visible = activeIndex >= 0 || isScrubbing;

    if (sim.scrubbing) {
      paintPhysics();
      return;
    }

    if (activeIndex < 0) {
      paintPhysics();
      return;
    }

    sim.targetX = activeIndex;
    // Snap without flying in from tab 0 on initial mount or from tabless routes (/settings).
    if (prev < 0 || prefersReducedMotion) {
      sim.x = activeIndex;
      sim.vx = 0;
      paintPhysics();
      return;
    }
    paintPhysics();
    if (Math.abs(sim.targetX - sim.x) >= 0.0012) {
      startSpring();
    }
  }, [
    activeIndex,
    isScrubbing,
    paintPhysics,
    prefersReducedMotion,
    startSpring,
  ]);

  // Cleanup timers and animation loop on unmount.
  useEffect(() => {
    const sim = simRef.current;
    return () => {
      if (sim.rafId !== null) {
        window.cancelAnimationFrame(sim.rafId);
        sim.rafId = null;
      }
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  const triggerRetap = (to: string) => {
    try {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? "instant" : "smooth",
      });
    } catch {
      window.scrollTo(0, 0);
    }
    if (to === "/social") {
      window.dispatchEvent(new CustomEvent("tropos:social-tab-retap"));
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || tabs.length === 0) return;
    // Desktop left rail lays tabs vertically; drag-scrub is mobile capsule only.
    if (typeof window !== "undefined" && window.innerWidth >= 1024) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      rect,
      active: false,
      hovered: activeIndex >= 0 ? activeIndex : -1,
    };

    // Immediate touch-reactive glass bloom under finger (iOS 26 UIGlassEffect feel).
    setIsPressed(true);
    simRef.current.targetPress = 0.65;
    startSpring();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.active) {
      // Yield to vertical scroll gestures; only engage on clear horizontal slide.
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SCRUB_THRESHOLD_PX) {
        dragRef.current = null;
        setIsPressed(false);
        simRef.current.targetPress = 0;
        startSpring();
        return;
      }
      if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
      drag.active = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setIsScrubbing(true);
      simRef.current.scrubbing = true;
      simRef.current.visible = true;
      simRef.current.targetPress = 1;
      // If starting from a tabless route (/settings), materialize lens right under thumb.
      if (activeIndex < 0) {
        const cellW = drag.rect.width / tabs.length;
        const startPos = rubberClamp(
          (event.clientX - drag.rect.left) / cellW - 0.5,
          tabs.length - 1
        );
        simRef.current.x = startPos;
        simRef.current.vx = 0;
      }
    }

    const cellW = drag.rect.width / tabs.length;
    const rawPos = (event.clientX - drag.rect.left) / cellW - 0.5;
    const clampedPos = rubberClamp(rawPos, tabs.length - 1);
    const nextIdx = Math.max(0, Math.min(tabs.length - 1, Math.round(rawPos)));

    simRef.current.targetX = clampedPos;
    startSpring();

    if (nextIdx !== drag.hovered) {
      drag.hovered = nextIdx;
      setScrubIndex(nextIdx);
      haptic("select");
      preloadTab(tabs[nextIdx].to);
    } else if (scrubIndex === null) {
      setScrubIndex(nextIdx);
    }
  };

  const finishScrub = (
    event: React.PointerEvent<HTMLDivElement>,
    commit: boolean
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    setIsPressed(false);
    simRef.current.targetPress = 0;

    if (!drag.active) {
      startSpring();
      return;
    }

    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const chosen = drag.hovered >= 0 ? tabs[drag.hovered] : undefined;
    simRef.current.scrubbing = false;
    setIsScrubbing(false);
    setScrubIndex(null);

    if (commit && chosen) {
      simRef.current.targetX = drag.hovered;
      startSpring();
      // Prevent the browser's trailing click from firing on the starting tab.
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressTimerRef.current = null;
      }, 120);
      if (chosen.to === pathname) {
        triggerRetap(chosen.to);
      } else {
        if (chosen.to !== activeTab) {
          markTabSwitchStart(activeTab, chosen.to);
        }
        navigate(chosen.to);
      }
    } else {
      simRef.current.visible = activeIndex >= 0;
      simRef.current.targetX = activeIndex >= 0 ? activeIndex : 0;
      startSpring();
    }
  };

  const visualIndex = scrubIndex ?? activeIndex;
  const showLens = (activeIndex >= 0 || isScrubbing) && tabs.length > 0;

  return (
    <nav
      aria-label="Main navigation"
      data-tab-bar
      data-mobile-hidden={mobileHidden ? "true" : undefined}
      className={cn(
        "bottom-nav-frame fixed bottom-0 left-0 right-0 z-30 lg:top-0 lg:right-auto lg:w-56 lg:border-r lg:border-border/60 lg:bg-card/85",
        mobileHidden && "hidden lg:block"
      )}
    >
      {canRefract && (
        <Suspense fallback={null}>
          <LiquidGlassDefs
            capsuleRef={capsuleRef}
            tabCount={tabs.length}
            enabled={canRefract}
            onReady={handleRefractReady}
          />
        </Suspense>
      )}
      <>
        <div className="hidden lg:flex items-center px-5 pt-6 pb-4">
          <span className="ds-wordmark text-foreground">Tropos</span>
        </div>
        {/* The wrapping <nav aria-label="Main navigation"> on the
        parent element already gives this surface the correct
        semantics. The Codex PR added role="tablist" but a real
        tablist needs role="tab" + aria-selected + roving tabindex
        + tabpanel relationships — none of which fit the
        page-navigation pattern. Removing the role rather than
        implementing a half-tablist that would confuse screen
        readers. */}
        <div
          ref={capsuleRef}
          data-refract={refractReady ? "true" : undefined}
          className="bottom-nav-frost max-w-md md:max-w-lg mx-auto rounded-full p-[5px] lg:max-w-none lg:mx-0 lg:rounded-none lg:px-3 lg:py-2"
        >
          <div
            ref={trackRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => finishScrub(event, true)}
            onPointerCancel={(event) => finishScrub(event, false)}
            className="relative flex w-full items-stretch select-none touch-pan-y lg:flex-col lg:gap-1"
          >
            {/* Mobile Liquid Glass droplet lens — driven by the 120fps harmonic
                spring solver above (velocity-coupled squash-stretch, parallax
                specular crescent, Fresnel crystal rim, and Chromium Snell's-law
                magnification). */}
            {showLens && (
              <div
                ref={lensRef}
                aria-hidden="true"
                data-nav-lens=""
                data-refract={refractReady ? "true" : undefined}
                data-pressed={isPressed ? "true" : undefined}
                data-scrubbing={isScrubbing ? "true" : undefined}
                className="bottom-nav-pill bottom-nav-lens rounded-full lg:hidden"
                style={{ width: `${100 / tabs.length}%` }}
              />
            )}
            {tabs.map((tab, tabIndex) => {
              const hasDot = tab.to === "/social" && socialNewActivity;
              const Icon = tab.icon;
              const isActive = activeTab === tab.to;
              const isHighlighted = visualIndex === tabIndex;
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  draggable={false}
                  onPointerEnter={(event) => {
                    if (!isActive && event.pointerType === "mouse")
                      preloadTab(tab.to);
                  }}
                  onPointerDown={() => {
                    if (!isActive) preloadTab(tab.to);
                  }}
                  onFocus={() => {
                    if (!isActive) preloadTab(tab.to);
                  }}
                  aria-label={
                    hasDot ? `${tab.label}, ${SOCIAL_NEW_ACTIVITY}` : tab.label
                  }
                  onClick={(event) => {
                    if (suppressClickRef.current) {
                      event.preventDefault();
                      suppressClickRef.current = false;
                      return;
                    }
                    haptic(isActive ? "light" : "select");
                    if (!isActive) {
                      markTabSwitchStart(activeTab, tab.to);
                    }
                    /* Tap on an already-active tab → scroll to top. The
                   standard iOS tab-bar convention applies to ALL tabs
                   (matches Twitter/X / Apple's first-party apps), so the
                   plain scroll-to-top runs for Home/Programme/Food/
                   Social/Progress alike.
                     Soc5 cross-cutting pin (3) additionally locks the
                   Social tab to *refresh its feed* on retap — that part
                   stays scoped to /social via the retap CustomEvent below;
                   the other tabs get scroll-to-top only. */
                    if (pathname === tab.to) {
                      triggerRetap(tab.to);
                    }
                  }}
                  className={cn(
                    // `min-w-0` lets flex-1 actually shrink the cells on
                    // iPhone SE width so the longest label ("Progress")
                    // doesn't push siblings off-screen. Active state comes
                    // from activeTabForPath; Link also preserves aria-current
                    // on owned routes such as /user/:uid outside /social.
                    "bottom-nav-link relative flex-1 min-w-0 min-h-[54px] flex flex-col items-center justify-center rounded-full py-[6px] motion-safe:transition-colors lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:min-h-[44px] lg:rounded-xl lg:px-3.5 lg:py-2.5",
                    isHighlighted
                      ? "bottom-nav-link--active"
                      : "text-foreground/75 hover:text-foreground lg:hover:bg-muted/45"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <>
                    {/* Desktop sidebar active indicator (mobile uses the
                        spring-physics Liquid Glass droplet above). */}
                    {isActive && (
                      <div className="bottom-nav-pill hidden lg:block absolute inset-0 rounded-xl z-0" />
                    )}
                    <div
                      ref={(el) => {
                        glyphRefs.current[tabIndex] = el;
                      }}
                      className="bottom-nav-glyph-wrap relative z-10"
                    >
                      <div className="bottom-nav-icon relative">
                        {/* DS3's own tab icons: an outline, and a
                            filled form drawn for the open tab. */}
                        <Icon active={isHighlighted} className="size-[22px]" />
                        {/* New activity is "new", not an error — the brand
                            token, NOT bg-destructive (reserved for genuine
                            errors / destructive states; a red dot
                            over-escalates ordinary news to "problem"). The
                            dot stays small, with no number, to keep the
                            five-tab bar calm; the count is on Social's bell,
                            and the tab's name carries the news. */}
                        {hasDot && (
                          <div
                            aria-hidden="true"
                            data-new-activity
                            className="absolute -top-1 -right-1 size-2 rounded-full bg-primary"
                          />
                        )}
                      </div>
                      <span
                        className={cn(
                          "bottom-nav-label max-w-full lg:text-sm",
                          isHighlighted ? "font-semibold" : "font-medium"
                        )}
                      >
                        {tab.label}
                      </span>
                    </div>
                    <kbd
                      aria-hidden="true"
                      className="relative z-10 ml-auto hidden lg:inline-flex text-xs font-mono tabular-nums text-muted-foreground"
                    >
                      {tabIndex + 1}
                    </kbd>
                  </>
                </Link>
              );
            })}
          </div>
        </div>
      </>
    </nav>
  );
}
