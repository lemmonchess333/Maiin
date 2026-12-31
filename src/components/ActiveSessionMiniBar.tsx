import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, m } from "framer-motion";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { buttonClasses } from "@/components/ui/buttonClasses";
import TintedIcon from "@/components/ui/TintedIcon";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import { useWorkoutToResume } from "@/hooks/useWorkoutToResume";
import { haptic } from "@/lib/haptic";
import { DURATION_FAST, EASE_OUT, SPRING_SNAP } from "@/lib/motion";
import { runTicks, sessionBar, type SessionBar } from "@/lib/sessionBar";
import { cn } from "@/lib/utils";

function isHiddenPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/program" ||
    pathname.startsWith("/program/lift") ||
    pathname.startsWith("/program/run") ||
    pathname === "/run" ||
    pathname === "/upgrade" ||
    pathname.startsWith("/empty-workout") ||
    pathname.startsWith("/routine/")
  );
}

/** Between the bar and the tabs under it, in px. */
const GAP = 8;
const HEIGHT = 62;
/** Down behind the tabs, where it comes from and goes back to. */
const BEHIND = { y: HEIGHT + GAP, opacity: 0 };

/** The bar itself, holding the page's room for as long as it is there. */
function Bar({ bar }: { bar: SessionBar }) {
  const run = bar.sport === "run";
  const link = useRef<HTMLAnchorElement>(null);
  /* Pages, toasts and docked buttons stand clear of the bar by its own
     height, which large text makes taller. */
  useEffect(() => {
    const root = document.documentElement.style;
    const measure = () =>
      root.setProperty(
        "--mini-bar-height",
        `${Math.max(HEIGHT, link.current?.offsetHeight ?? 0) + GAP}px`
      );
    measure();
    const watch =
      typeof ResizeObserver === "undefined" || !link.current
        ? null
        : new ResizeObserver(measure);
    if (link.current) watch?.observe(link.current);
    return () => {
      watch?.disconnect();
      root.removeProperty("--mini-bar-height");
    };
  }, []);
  return (
    <Link
      ref={link}
      to={bar.to}
      onClick={() => haptic("light")}
      className="session-bar @container pointer-events-auto relative block overflow-hidden motion-safe:transition-transform motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {/* In very large text the words have the width to themselves, and the
          button stands under them. */}
      <span className="flex min-h-[62px] items-center gap-3 px-[11px] py-2 @max-[13em]:flex-col @max-[13em]:items-stretch @max-[13em]:gap-2 @max-[13em]:pt-3">
        <span aria-hidden="true" className="relative @max-[15em]:hidden">
          {bar.live && (
            <span
              data-testid="mini-bar-live"
              className="session-breath absolute inset-0 rounded-full bg-running"
            />
          )}
          <TintedIcon
            icon={run ? RunIcon : LiftIcon}
            tone={run ? "running" : "lifting"}
            className="relative"
          />
        </span>
        <span className="min-w-0 flex-1 @max-[15em]:pl-3">
          <span className="block truncate text-base font-bold leading-tight text-foreground">
            {bar.title}
          </span>
          <span
            data-testid="mini-bar-detail"
            className="mt-0.5 line-clamp-2 text-sm font-mono tabular-nums leading-tight text-muted-foreground"
          >
            {bar.detail}
          </span>
        </span>
        {/* Drawn as a button, but the whole bar is the one tap. */}
        <span
          className={buttonClasses({
            variant: bar.action === "Review & save" ? "primary" : "secondary",
            size: "sm",
            className: "min-h-[40px] shrink-0 px-4 text-sm",
          })}
        >
          {bar.action === "Review & save" ? (
            /* "Review" where the bar is narrow: the words before it
               matter more than the whole of the button's. */
            <span>
              Review<span className="@max-[20em]:hidden"> & save</span>
            </span>
          ) : (
            bar.action
          )}
        </span>
      </span>
      {bar.progress !== null && bar.progress > 0 && (
        <span
          aria-hidden="true"
          data-testid="mini-bar-progress"
          className="absolute inset-x-[34px] bottom-px h-[3px] overflow-hidden rounded-full bg-muted-foreground/20"
        >
          <span
            className={cn(
              "block h-full rounded-r-full motion-safe:transition-[width] motion-safe:duration-300",
              run
                ? "bg-running"
                : "bg-linear-to-r from-lifting to-lifting-strong"
            )}
            style={{ width: `${Math.round(bar.progress * 100)}%` }}
          />
        </span>
      )}
    </Link>
  );
}

/**
 * The session that waits, in a bar over the tabs on every page but Home and
 * Train, which show it themselves (owner, 26 December 2026, §14bc). Solid,
 * with the page fading out behind it, so what is under it never shows
 * through its words; its button says where the tap goes. It rises from
 * behind the tabs and goes back the same way. With a run and a workout both
 * open it is the run's.
 */
export default function ActiveSessionMiniBar({
  uid,
  pathname,
}: {
  uid: string | null;
  pathname: string;
}) {
  const inFlight = useSessionsInFlight(uid);
  const workout = useWorkoutToResume(uid, inFlight);
  const motionSafe = useMotionSafe();
  const showing = Boolean(uid) && !isHiddenPath(pathname);
  const ticking = showing && runTicks(inFlight.run);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ticking]);

  const bar = showing ? sessionBar({ run: inFlight.run, workout }, now) : null;
  return (
    <AnimatePresence>
      {bar && (
        <div
          key="session"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-30 lg:left-56"
        >
          <m.div
            aria-hidden="true"
            className="session-fade absolute inset-x-0 bottom-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
          />
          <m.div
            className="relative px-4"
            style={{
              marginBottom: `calc(var(--tab-bar-height) + var(--safe-bottom) + ${GAP}px)`,
            }}
            initial={motionSafe(BEHIND)}
            animate={{ y: 0, opacity: 1 }}
            exit={motionSafe(BEHIND)}
            transition={SPRING_SNAP}
          >
            <div className="mx-auto max-w-md md:max-w-lg lg:max-w-2xl">
              <Bar bar={bar} />
            </div>
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
}
