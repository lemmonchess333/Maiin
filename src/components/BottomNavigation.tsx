import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { TabIcon } from "@/components/icons/TabIcons";
import { activeTabForPath } from "@/lib/activeTab";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { preloadTab } from "@/lib/preloadTab";
import { markTabSwitchStart } from "@/lib/perfTelemetry";

interface BottomNavigationProps {
  tabs: readonly { to: string; icon: TabIcon; label: string }[];
  pathname: string;
  search?: string;
  from?: string | null;
  /** The notification tray holds something unread: someone's props, a
   *  comment, a follow request (App1 Q34). A dot on Social, and the tab's
   *  name says so. It clears when the tray is opened, not on this tab. */
  socialNewActivity: boolean;
}

/** What the Social tab's name adds while its dot shows: "Social, new
 *  activity". The dot is drawn for sight; this is the same news for
 *  VoiceOver (DESIGN_GUIDE §10). */
export const SOCIAL_NEW_ACTIVITY = "new activity";

/** Horizontal movement (px) before a touch/pointer drag enters Liquid Glass
 *  thumb-scrub mode, leaving normal taps handled natively by `<Link>`. */
const SCRUB_THRESHOLD_PX = 8;

/** Clamp a drag offset to `[0, max]` with soft rubber-band past either end. */
function rubberClamp(val: number, max: number): number {
  if (val < 0) return val * 0.22;
  if (val > max) return max + (val - max) * 0.22;
  return val;
}

/** Web navigation surface. Layout owns routes and data; a future native
 * bar can replace this renderer without changing page content or queries.
 * Styled after Apple Liquid Glass: translucent optical capsule, specular
 * edges, GPU-composited gliding active lens, and thumb drag-to-scrub. */
export default function BottomNavigation({
  tabs,
  pathname,
  search,
  from,
  socialNewActivity,
}: BottomNavigationProps) {
  const navigate = useNavigate();
  const activeTab = activeTabForPath(pathname, { search, from });
  const activeIndex = tabs.findIndex((t) => t.to === activeTab);
  const prefersReducedMotion = useReducedMotion();

  const trackRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  const [scrubPos, setScrubPos] = useState<number | null>(null);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);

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
        return;
      }
      if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
      drag.active = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    const cellW = drag.rect.width / tabs.length;
    const rawPos = (event.clientX - drag.rect.left) / cellW - 0.5;
    const clampedPos = rubberClamp(rawPos, tabs.length - 1);
    const nextIdx = Math.max(0, Math.min(tabs.length - 1, Math.round(rawPos)));

    setScrubPos(clampedPos);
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
    if (!drag.active) return;

    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const chosen = drag.hovered >= 0 ? tabs[drag.hovered] : undefined;
    setScrubPos(null);
    setScrubIndex(null);

    if (commit && chosen) {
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
    }
  };

  const isScrubbing = scrubPos !== null;
  const visualIndex = scrubIndex ?? activeIndex;
  const lensOffset = scrubPos ?? (activeIndex >= 0 ? activeIndex : 0);

  return (
    <nav
      aria-label="Main navigation"
      data-tab-bar
      className="bottom-nav-frame fixed bottom-0 left-0 right-0 z-30 lg:top-0 lg:right-auto lg:w-56 lg:border-r lg:border-border/60 lg:bg-card/85"
    >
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
        <div className="bottom-nav-frost max-w-md md:max-w-lg mx-auto rounded-full p-[5px] lg:max-w-none lg:mx-0 lg:rounded-none lg:px-3 lg:py-2">
          <div
            ref={trackRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => finishScrub(event, true)}
            onPointerCancel={(event) => finishScrub(event, false)}
            className="relative flex w-full items-stretch select-none touch-pan-y lg:flex-col lg:gap-1"
          >
            {/* Mobile gliding Liquid Glass lens — pure GPU transform (zero
                main-thread DOM reads on route transitions). Magnifies gently
                when thumb-scrubbing across tabs like iOS 26 Liquid Glass. */}
            {(activeIndex >= 0 || isScrubbing) && tabs.length > 0 && (
              <div
                aria-hidden="true"
                data-nav-lens=""
                data-scrubbing={isScrubbing ? "true" : undefined}
                className="bottom-nav-pill bottom-nav-lens rounded-full lg:hidden"
                style={{
                  width: `${100 / tabs.length}%`,
                  transform: isScrubbing
                    ? `translate3d(${lensOffset * 100}%, 0, 0) scale(1.05, 1.07)`
                    : `translate3d(${lensOffset * 100}%, 0, 0)`,
                }}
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
                    "bottom-nav-link relative flex-1 min-w-0 min-h-[54px] flex flex-col items-center justify-center gap-[4px] rounded-full py-[6px] motion-safe:transition-colors lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:min-h-[44px] lg:rounded-xl lg:px-3.5 lg:py-2.5",
                    isHighlighted
                      ? "bottom-nav-link--active"
                      : "text-foreground/75 hover:text-foreground lg:hover:bg-muted/45"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <>
                    {/* Desktop sidebar active indicator (mobile uses the
                        gliding Liquid Glass lens above). */}
                    {isActive && (
                      <div className="bottom-nav-pill hidden lg:block absolute inset-0 rounded-xl z-0" />
                    )}
                    <div className="bottom-nav-icon relative z-10">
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
                        "bottom-nav-label relative z-10 max-w-full lg:text-sm",
                        isHighlighted ? "font-semibold" : "font-medium"
                      )}
                    >
                      {tab.label}
                    </span>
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
