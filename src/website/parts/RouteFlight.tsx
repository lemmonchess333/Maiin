import "./RouteFlight.css";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import { clsx } from "clsx";
import { formatClock } from "@/utils/formatters";

/** The run at one moment of the film, from its own recording. */
export interface FlightPoint {
  km: number;
  seconds: number;
  paceS: number;
  climbM: number;
}

export interface FlightFilm {
  webm?: string;
  mp4: string;
}

/** A wide window on an unmetered line, with motion allowed: the film may
 *  start itself. Anywhere else it waits for a press. */
function mayStartItself(): boolean {
  const line = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return (
    window.matchMedia("(min-width: 768px)").matches &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches &&
    line?.saveData !== true &&
    !(line?.effectiveType && line.effectiveType !== "4g")
  );
}

/**
 * A finished run flown over the map: one film, with a line to drag to any
 * place in the run. Nothing of it is fetched before it is about to play:
 * within a screen of the window on a wide page, on the press on a phone.
 * It plays once and stops at the end.
 */
export default function RouteFlight({
  film,
  poster,
  points,
  captions = [],
  about,
  className,
}: {
  film: { wide: FlightFilm; tall: FlightFilm };
  poster: { wide: string; tall: string };
  /** Evenly spaced along the film, its first frame to its last. */
  points: readonly FlightPoint[];
  /** Said from `km` on, until the next one. */
  captions?: readonly { km: number; line: string }[];
  /** What the film shows, for someone who cannot see it. */
  about: string;
  className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);

  const load = () => {
    const el = video.current;
    if (!el || el.src) return el;
    const source = window.matchMedia("(min-width: 768px)").matches
      ? film.wide
      : film.tall;
    el.src =
      source.webm && el.canPlayType('video/webm; codecs="vp9"')
        ? source.webm
        : source.mp4;
    return el;
  };
  const play = () => {
    const el = load();
    if (!el) return;
    if (el.ended) el.currentTime = 0;
    el.play().catch(() => setPlaying(false));
  };

  // The observers live as long as the part; what they call is the latest.
  const now = useRef({ load, play });
  useEffect(() => {
    now.current = { load, play };
  });
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined" || !mayStartItself())
      return;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        now.current.load();
      },
      { rootMargin: "100% 0px" }
    );
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.5) return;
        seen.disconnect();
        now.current.play();
      },
      { threshold: 0.5 }
    );
    near.observe(el);
    seen.observe(el);
    return () => {
      near.disconnect();
      seen.disconnect();
    };
  }, []);

  const point =
    points[Math.min(points.length - 1, Math.round(at * (points.length - 1)))];
  const caption = captions.filter((c) => point.km >= c.km).at(-1);

  return (
    <div ref={box} className={clsx("route-flight", className)}>
      <picture>
        <source media="(min-width: 768px)" srcSet={poster.wide} />
        <img src={poster.tall} alt="" loading="lazy" decoding="async" />
      </picture>
      <video
        ref={video}
        muted
        playsInline
        preload="none"
        tabIndex={-1}
        aria-describedby={`${id}-about`}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => {
          const { currentTime, duration } = event.currentTarget;
          if (duration > 0) setAt(currentTime / duration);
        }}
      />
      <p id={`${id}-about`} className="sr-only">
        {about}
      </p>
      <div className="route-flight-foot">
        <div className="site-container">
          <p className="site-lede min-h-[2lh] max-w-[26em] font-semibold md:min-h-0">
            {caption?.line}
          </p>
          <dl className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-2 tabular-nums">
            <div>
              <dt className="sr-only">Distance</dt>
              <dd className="site-figure">
                {point.km.toFixed(2)}
                <span className="ml-1.5 text-xl font-semibold tracking-normal">
                  km
                </span>
              </dd>
            </div>
            <div>
              <dt className="sr-only">Time</dt>
              <dd className="text-2xl font-bold">
                {formatClock(point.seconds)}
              </dd>
            </div>
            <div>
              <dt className="sr-only">Pace</dt>
              <dd className="text-2xl font-bold">
                {formatClock(point.paceS)} /km
              </dd>
            </div>
            <div>
              <dt className="sr-only">Climb</dt>
              <dd className="text-2xl font-bold">
                {Math.round(point.climbM)} m climbed
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex items-center gap-4">
            <button
              type="button"
              className="route-flight-play"
              aria-label={playing ? "Pause the flight" : "Play the flight"}
              onClick={() => {
                if (playing) video.current?.pause();
                else play();
              }}
            >
              {playing ? (
                <Pause
                  className="size-[22px]"
                  fill="currentColor"
                  strokeWidth={0}
                />
              ) : (
                <Play
                  className="size-[22px] translate-x-px"
                  fill="currentColor"
                  strokeWidth={0}
                />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(at * 1000)}
              aria-label="Place in the run"
              aria-valuetext={`${point.km.toFixed(1)} km`}
              style={{ "--at": `${String(at * 100)}%` } as CSSProperties}
              onChange={(event) => {
                const next = Number(event.target.value) / 1000;
                setAt(next);
                const el = load();
                if (!el) return;
                el.pause();
                const go = () => {
                  el.currentTime = next * el.duration;
                };
                if (el.readyState >= 1) go();
                else {
                  el.addEventListener("loadedmetadata", go, { once: true });
                  el.load();
                }
              }}
            />
          </div>
          <p className="site-small mt-2 flex flex-wrap gap-x-1.5">
            Example run. Map
            <a
              href="https://openfreemap.org"
              className="inline-flex min-h-[24px] items-center underline underline-offset-4"
            >
              OpenFreeMap
            </a>
            © OpenMapTiles, data from
            <a
              href="https://www.openstreetmap.org/copyright"
              className="inline-flex min-h-[24px] items-center underline underline-offset-4"
            >
              OpenStreetMap
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
