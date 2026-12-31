import { EASE_OUT_CSS } from "@/lib/motion";
import { useEffect, useId, useRef, useState } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  WATER_SURFACE,
  WAVE_FADE_PX,
  WAVE_FOOT_PX,
} from "@/components/home/waterFill";

interface WaterWaveProps {
  splash: number;
}

/** One tile's width of wave, in the SVG's units. */
const TILE = 400;
const HEIGHT = 2 * WAVE_FOOT_PX;
const AMPLITUDE = 3;

/**
 * A wave that repeats every TILE units, drawn `tiles` wide: every
 * component has a whole number of cycles per tile, so a strip two tiles
 * wide slid left by one tile looks exactly as it started, and the loop
 * has no seam.
 */
function periodicPath(
  tiles: number,
  waves: { cycles: number; size: number; phase: number }[]
): string {
  const width = TILE * tiles;
  const points = 80 * tiles;
  let d = `M 0 ${HEIGHT}`;
  for (let index = 0; index <= points; index += 1) {
    const x = (index / points) * width;
    const y = waves.reduce(
      (sum, wave) =>
        sum +
        Math.sin((x / TILE) * Math.PI * 2 * wave.cycles + wave.phase) *
          AMPLITUDE *
          wave.size,
      HEIGHT / 2
    );
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d} L ${width} ${HEIGHT} Z`;
}

const FRONT = [
  { cycles: 2, size: 1, phase: 0 },
  { cycles: 3, size: 0.4, phase: 1.1 },
];
const BACK = [
  { cycles: 2, size: 0.7, phase: 2.1 },
  { cycles: 5, size: 0.28, phase: 0.4 },
];
const FRONT_STRIP = periodicPath(2, FRONT);
const BACK_STRIP = periodicPath(2, BACK);
const FRONT_AT_REST = periodicPath(1, FRONT);

/** The front wave's tint, faded out over its foot where the fill fades in
 *  (`waterFill.ts`). In the drawing's own units, so the still wave and the
 *  moving strip share it. */
function SurfaceTint({ id }: { id: string }) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1="0"
      y1="0"
      x2="0"
      y2={HEIGHT}
    >
      <stop offset={1 - WAVE_FADE_PX / HEIGHT} stopColor={WATER_SURFACE} />
      <stop offset="1" stopColor={WATER_SURFACE} stopOpacity="0" />
    </linearGradient>
  );
}

/** How long each wave takes to travel one tile; different, so they drift. */
const FRONT_MS = 8000;
const BACK_MS = 13000;
const SLIDE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-50%)" },
];
/** A splash: the surface stands taller, then settles back. */
const SPLASH: Keyframe[] = [
  { transform: "scaleY(2.4)" },
  { transform: "scaleY(1)" },
];
const SPLASH_OPTIONS: KeyframeAnimationOptions = {
  duration: 1400,
  easing: EASE_OUT_CSS,
};

function play(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): Animation | null {
  if (!el || typeof el.animate !== "function") return null;
  return el.animate(keyframes, options);
}

/**
 * The water's surface. Each wave is drawn once, two tiles wide, and slid
 * sideways by the Web Animations API: a transform the compositor runs, so
 * the main thread does no work per frame. Do not go back to rebuilding the
 * paths' `d` on a loop: each rewrite costs a style, layout and paint pass,
 * and at thirty a second that is about a fifth of the main thread while
 * Home sits still (measured at 6x CPU slowdown). A splash is a one-off
 * scaleY of both waves.
 *
 * The slide pauses while the tile is off-screen or the app is in the
 * background, and Reduce Motion gets a still surface.
 */
export default function WaterWave({ splash }: WaterWaveProps) {
  const reducedMotion = useReducedMotion();
  const gradientId = useId().replace(/:/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const slides = useRef<Animation[]>([]);
  /** The drawing the slides run on. */
  const slidOn = useRef<Element | null>(null);
  /** The splash last played, and the surface it played on. */
  const splashed = useRef<{
    on: Element;
    splash: number;
    animation: Animation | null;
  } | null>(null);
  const [active, setActive] = useState(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible"
  );

  // Whether anyone can see it: on-screen and the app in the foreground.
  useEffect(() => {
    if (reducedMotion) return;
    const element = rootRef.current;
    if (!element) return;

    let onScreen = true;
    const sync = () =>
      setActive(onScreen && document.visibilityState === "visible");
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            onScreen = entries[0]?.isIntersecting ?? true;
            sync();
          });

    observer?.observe(element);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [reducedMotion]);

  // The two slides, started once on each drawing of the waves. A tab that
  // is left cleans its effects up but keeps the waves (Layout's <Activity>),
  // so they are paused rather than cancelled there: started afresh, the
  // water jumped back to where it began on every return to the tab.
  useEffect(() => {
    if (reducedMotion) return;
    const back = backRef.current;
    if (back && slidOn.current !== back) {
      slidOn.current = back;
      slides.current = [
        play(back, SLIDE, {
          duration: BACK_MS,
          iterations: Infinity,
          easing: "linear",
        }),
        play(frontRef.current, SLIDE, {
          duration: FRONT_MS,
          iterations: Infinity,
          easing: "linear",
        }),
      ].filter((animation): animation is Animation => animation !== null);
    }
    const running = slides.current;
    return () => {
      for (const animation of running) animation.pause();
    };
  }, [reducedMotion]);

  useEffect(() => {
    for (const animation of slides.current) {
      if (active) animation.play();
      else animation.pause();
    }
  }, [active, reducedMotion]);

  // The surface stands up as the water arrives and on each new drink, and
  // not again for a drink it has already stood up for.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (reducedMotion || !surface) return;
    const last = splashed.current;
    if (last?.on === surface && last.splash === splash) return;
    last?.animation?.cancel();
    splashed.current = {
      on: surface,
      splash,
      animation: play(surface, SPLASH, SPLASH_OPTIONS),
    };
  }, [splash, reducedMotion]);

  if (reducedMotion) {
    return (
      <svg
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${TILE} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-0 pointer-events-none"
        style={{ transform: `translateY(-${WAVE_FOOT_PX}px)` }}
        aria-hidden="true"
      >
        <defs>
          <SurfaceTint id={`${gradientId}-front`} />
        </defs>
        <path fill={`url(#${gradientId}-front)`} d={FRONT_AT_REST} />
      </svg>
    );
  }

  return (
    <div
      ref={rootRef}
      data-water-wave
      className="absolute inset-x-0 top-0 pointer-events-none"
      style={{ height: HEIGHT, transform: `translateY(-${WAVE_FOOT_PX}px)` }}
      aria-hidden="true"
    >
      <div ref={surfaceRef} className="absolute inset-0">
        <div
          ref={backRef}
          className="absolute inset-y-0 left-0 w-[200%] will-change-transform"
        >
          <svg
            width="100%"
            height={HEIGHT}
            viewBox={`0 0 ${TILE * 2} ${HEIGHT}`}
            preserveAspectRatio="none"
            className="block"
          >
            {/* Fades out by the foot of the band, where the fill takes over
                from the front wave alone. */}
            <defs>
              <linearGradient
                id={`${gradientId}-back`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="30%" stopColor="rgba(58, 153, 186, 0.14)" />
                <stop offset="100%" stopColor="rgba(58, 153, 186, 0)" />
              </linearGradient>
            </defs>
            <path fill={`url(#${gradientId}-back)`} d={BACK_STRIP} />
          </svg>
        </div>
        <div
          ref={frontRef}
          className="absolute inset-y-0 left-0 w-[200%] will-change-transform"
        >
          <svg
            width="100%"
            height={HEIGHT}
            viewBox={`0 0 ${TILE * 2} ${HEIGHT}`}
            preserveAspectRatio="none"
            className="block"
          >
            <defs>
              <SurfaceTint id={`${gradientId}-front`} />
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(255,255,255,0.25)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
            </defs>
            <path fill={`url(#${gradientId}-front)`} d={FRONT_STRIP} />
            <path
              fill={`url(#${gradientId})`}
              d={FRONT_STRIP}
              style={{ clipPath: `inset(0 0 ${HEIGHT - 6}px 0)` }}
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
