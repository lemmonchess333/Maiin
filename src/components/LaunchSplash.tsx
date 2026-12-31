import { EASE_OUT_CSS } from "@/lib/motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { MARK_BAR, MARK_STEM, MARK_VIEWBOX } from "@/lib/brandMark";
import {
  flightBetween,
  flightFrames,
  isAutomated,
  settled,
  type Box,
  type Flight,
} from "@/lib/launchSplash";
import { hideNativeLaunchImage } from "@/lib/nativeLaunchImage";

/** As the stem seats, both halves lift together for a beat. The
 * notch stays open. The violet light plays within the same time. */
const RISE_MS = 210;
const RISE_SOLID_MS = 76;
const CONTACT = 0.62;
/** Reduce Motion: the stem fades in where it will stay. */
const APPEAR_MS = 100;
/** Still loading once the mark is whole, it breathes, so a slow start
 *  looks like work rather than a hang. It waits a beat first, so a quick
 *  start never sees it, and eases back to rest as the mark leaves. */
const BREATHE_AFTER_MS = 500;
const BREATH_MS = 1100;
const BREATH_SCALE = 0.95;
const BREATH_EASE = "cubic-bezier(0.37, 0, 0.63, 1)";
const SETTLE_MS = 180;
/** The mark's flight into Home's header. Its timing is in its keyframes
 *  (flightFrames' spring), played linearly. The ground starts to clear a
 *  couple of frames after the mark moves, so the mark leaves solid ground
 *  first. */
const FLIGHT_MS = 260;
const GROUND_AFTER_MS = 24;
const GROUND_MS = 180;
/** Leaving anywhere else, the mark lifts a little as it fades. */
const FADE_MS = 150;
const LIFT_TO = "translateY(-5%)";
const EASE_OUT = EASE_OUT_CSS;
/** The workout can be ready before the food log. If neither the
 * session nor the existing page signal arrives, reveal the skeleton
 * on the same deadline as before. */
const CONTENT_WAIT_MS = 900;
/** How long to look for Home's header mark at all; past it the overlay
 *  fades instead. */
const TARGET_WAIT_MS = 1400;
/** Frames the header mark must hold still before the mark lands on it:
 *  the header eases into place, and its last frames move by fractions
 *  of a pixel, so one quiet frame is not proof it has stopped. */
const SETTLED_FRAMES = 2;
/** Past this the overlay leaves whatever the app is doing; the spinner
 *  beneath it says the app is still loading. */
const HOLD_MAX_MS = 10_000;

const box = (r: DOMRect): Box => ({
  left: r.left,
  top: r.top,
  width: r.width,
  height: r.height,
});

/** `Element.animate` where there is one. Every browser the app runs in has
 *  it; jsdom does not, and without it the sequence still runs on its
 *  timers, only without the motion. */
function play(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): Animation | null {
  if (!el || typeof el.animate !== "function") return null;
  return el.animate(keyframes, options);
}

type Leaving = { flight: Flight | null; lift: boolean; colour?: string };

/**
 * The launch animation. While the app loads, the phone shows the launch
 * image: the mark's bar alone (`scripts/art/gen-splash.mjs`). index.html
 * paints the same bar at the same size (#boot-splash) until the bundle
 * runs, and this takes over from it:
 *
 *  1. once its first frame is on screen, the native launch image goes
 *     (it is the same frame), so what follows is seen;
 *  2. the stem rises into the bar, completing the mark;
 *  3. it waits for the app (auth resolved; on Home, Home's header mark
 *     holding still and today’s training ready), breathing if that is slow;
 *  4. on Home, the mark flies into the header's mark along a soft arc as
 *     the overlay fades and the page shows; anywhere else it lifts away as
 *     the overlay fades.
 *
 * Every movement is a transform or an opacity on an element of its own,
 * played by the Web Animations API, so the browser can run it off the main
 * thread: the rise plays while the bundle is still starting and the flight
 * while Home renders, and neither waits on JavaScript for its frames (the
 * framer-driven version visibly stalled mid-flight). The stem rises on a
 * layer of its own and joins the bar's drawing once it is in place, so
 * the flight moves one mark.
 *
 * The ground is the page's colour in the theme the launch opened in, as
 * the launch image is, and stays it to the end: an account whose theme
 * differs turns the page beneath, not the screen in view. Reduce Motion: the stem fades in where it stays, nothing
 * breathes, and the overlay fades, with no rise, lift or flight. Under
 * automation it never shows (isAutomated).
 *
 * Decorative and aria-hidden: the app's own "Loading Tropos" status sits
 * beneath it. It never takes a pointer.
 */
export default function LaunchSplash({
  loading,
  homeEligible,
}: {
  loading: boolean;
  homeEligible: boolean;
}) {
  const [automated] = useState(() =>
    isAutomated(typeof navigator === "undefined" ? undefined : navigator)
  );
  const reduce = useReducedMotion();
  const { pathname } = useLocation();
  const groundRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const stemRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  const [risen, setRisen] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [done, setDone] = useState(false);

  // Take over index.html's static first frame, in the same paint.
  useLayoutEffect(() => {
    document.getElementById("boot-splash")?.remove();
    document.documentElement.classList.remove("booting");
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setOverdue(true), HOLD_MAX_MS);
    return () => window.clearTimeout(t);
  }, []);

  // Once the first frame has been drawn, the native launch image can go,
  // and the stem rises a frame later, in view. Until then the stem's
  // layer is transparent (its CSS), so the frame is the bar alone.
  useEffect(() => {
    if (automated || risen) return;
    let raf = 0;
    let timer = 0;
    const motions: (Animation | null)[] = [];
    const nextFrame = (then: () => void) => {
      raf = requestAnimationFrame(then);
    };
    nextFrame(() =>
      nextFrame(() => {
        void hideNativeLaunchImage();
        nextFrame(() => {
          const stem = stemRef.current;
          if (reduce) {
            motions.push(
              play(stem, [{ opacity: 0 }, { opacity: 1 }], {
                duration: APPEAR_MS,
                easing: "linear",
                fill: "forwards",
              })
            );
          } else {
            motions.push(
              play(
                stem,
                [
                  {
                    transform: "translateY(32%) scaleY(0.74)",
                    easing: EASE_OUT,
                  },
                  {
                    transform: "translateY(-4%) scaleY(1)",
                    offset: CONTACT,
                    easing: EASE_OUT,
                  },
                  { transform: "translateY(0) scaleY(1)" },
                ],
                { duration: RISE_MS, fill: "both" }
              ),
              play(
                bodyRef.current?.querySelector(".launch-splash-mark") ?? null,
                [
                  { transform: "translateY(0)", offset: CONTACT - 0.16 },
                  {
                    transform: "translateY(-4%)",
                    offset: CONTACT,
                    easing: EASE_OUT,
                  },
                  { transform: "translateY(0)" },
                ],
                { duration: RISE_MS }
              ),
              play(
                lightRef.current,
                [
                  { opacity: 0, transform: "scale(0.24)" },
                  { opacity: 1, transform: "scale(0.74)", offset: CONTACT },
                  { opacity: 0, transform: "scale(1)" },
                ],
                { duration: RISE_MS }
              ),
              play(stem, [{ opacity: 0 }, { opacity: 1 }], {
                duration: RISE_SOLID_MS,
                easing: "linear",
                fill: "forwards",
              })
            );
          }
          timer = window.setTimeout(
            () => setRisen(true),
            reduce ? APPEAR_MS : RISE_MS
          );
        });
      })
    );
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      for (const m of motions) m?.cancel();
    };
  }, [automated, risen, reduce]);

  const ready = (!loading && risen) || overdue;
  const waitForHome = homeEligible && pathname === "/" && !overdue;

  // A slow start: after a beat, the whole mark breathes until it leaves.
  useEffect(() => {
    if (automated || !risen || leaving || reduce) return;
    const body = bodyRef.current;
    let breath: Animation | null = null;
    const t = window.setTimeout(() => {
      breath = play(
        body,
        [{ transform: "scale(1)" }, { transform: `scale(${BREATH_SCALE})` }],
        {
          duration: BREATH_MS,
          easing: BREATH_EASE,
          iterations: Infinity,
          direction: "alternate",
        }
      );
    }, BREATHE_AFTER_MS);
    return () => {
      window.clearTimeout(t);
      if (!breath || !body) return;
      // Back to rest from wherever the breath had got to, not with a jump.
      // The flight measured the mark at rest, so this has to finish
      // before it lands, and does.
      const now = getComputedStyle(body).transform;
      breath.cancel();
      if (body.isConnected && now && now !== "none") {
        play(body, [{ transform: now }, { transform: "scale(1)" }], {
          duration: SETTLE_MS,
          easing: EASE_OUT,
        });
      }
    };
  }, [automated, risen, leaving, reduce]);

  useEffect(() => {
    if (automated || leaving || !ready) return;
    // The decision is taken in a frame callback and then kept, so a later
    // change (a route, a profile) cannot bring the overlay back.
    let raf = 0;
    let last: Box | null = null;
    let still = 0;
    const started = performance.now();
    const leave = (flight: Flight | null, colour?: string) =>
      setLeaving({ flight, lift: !flight && !reduce, colour });
    const look = () => {
      if (!waitForHome) {
        leave(null);
        return;
      }
      const waited = performance.now() - started;
      const home = document.querySelector("[data-launch-home]");
      const target = home?.querySelector("[data-brand-mark]");
      const mark = markRef.current;
      if (target && mark) {
        const to = box(target.getBoundingClientRect());
        still = to.height > 0 && settled(last, to) ? still + 1 : 0;
        last = to;
        const pageReady =
          home?.getAttribute("data-launch-home") === "ready" ||
          home?.hasAttribute("data-page-ready");
        if (
          still >= SETTLED_FRAMES &&
          (pageReady || waited > CONTENT_WAIT_MS)
        ) {
          const from = box(mark.getBoundingClientRect());
          if (!reduce && from.height > 0) {
            leave(flightBetween(from, to), getComputedStyle(target).color);
          } else {
            leave(null);
          }
          return;
        }
      }
      if (waited > TARGET_WAIT_MS) {
        leave(null);
        return;
      }
      raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [automated, leaving, ready, waitForHome, reduce]);

  // While the mark flies, the header's own mark waits under it, so the
  // page never shows two. The overlay ends when its motion has run, on a
  // timer rather than on the animations' own completion, which jsdom and
  // a cancelled animation never report. The header's mark comes back
  // first, under the landed one, so no frame shows none.
  useEffect(() => {
    if (!leaving) return;
    const root = document.documentElement;
    const mark = markRef.current;
    const ground = groundRef.current;
    const motions: (Animation | null)[] = [];
    if (leaving.flight) {
      root.classList.add("launching");
      // It takes the header mark's own colour on the way: white on a
      // photograph, near black on a bright one.
      if (mark && leaving.colour)
        mark.style.setProperty("--landing", leaving.colour);
      motions.push(
        play(
          mark,
          flightFrames(leaving.flight).map((transform) => ({ transform })),
          { duration: FLIGHT_MS, easing: "linear", fill: "forwards" }
        ),
        play(ground, [{ opacity: 1 }, { opacity: 0 }], {
          duration: GROUND_MS,
          delay: GROUND_AFTER_MS,
          easing: "linear",
          fill: "both",
        })
      );
    } else {
      motions.push(
        play(
          mark,
          leaving.lift
            ? [
                { opacity: 1, transform: "translateY(0)" },
                { opacity: 0, transform: LIFT_TO },
              ]
            : [{ opacity: 1 }, { opacity: 0 }],
          { duration: FADE_MS, easing: EASE_OUT, fill: "forwards" }
        ),
        play(ground, [{ opacity: 1 }, { opacity: 0 }], {
          duration: FADE_MS,
          easing: "linear",
          fill: "forwards",
        })
      );
    }
    const t = window.setTimeout(
      () => {
        root.classList.remove("launching");
        // The clock is over the page from here (systemChrome.ts).
        delete root.dataset.launch;
        setDone(true);
      },
      (leaving.flight ? FLIGHT_MS : FADE_MS) + 50
    );
    return () => {
      window.clearTimeout(t);
      root.classList.remove("launching");
      for (const m of motions) m?.cancel();
    };
  }, [leaving]);

  if (automated || done) return null;

  return (
    <div className="launch-splash" aria-hidden="true" data-launch-splash="">
      <div ref={groundRef} className="launch-splash-ground" />
      <div ref={markRef} className="launch-splash-flight">
        <div ref={bodyRef} className="launch-splash-body">
          {!risen && !reduce && (
            <div ref={lightRef} className="launch-splash-light" />
          )}
          <svg
            className="launch-splash-mark"
            viewBox={MARK_VIEWBOX}
            focusable="false"
          >
            <path d={MARK_BAR} fill="currentColor" />
            {/* Once risen, the stem is part of the one drawing the flight
                moves. */}
            {risen && <path d={MARK_STEM} fill="currentColor" />}
          </svg>
          {/* Rising, the stem is on a layer of its own that the browser
              can move without repainting the bar. */}
          {!risen && (
            <div ref={stemRef} className="launch-splash-stem">
              <svg viewBox={MARK_VIEWBOX} focusable="false">
                <path d={MARK_STEM} fill="currentColor" />
              </svg>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
