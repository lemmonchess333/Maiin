import "./RouteFlight.css";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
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
 * It plays once and stops at the end, which is also where it stands until
 * it has played: the poster is the film's last frame, with the whole route
 * drawn and the run's own figures.
 */
export default function RouteFlight({
  film,
  poster,
  points,
  captions = [],
  about,
  className,
  children,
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
  /** What stands over the top of the film. */
  children?: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const clear = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(1);

  const load = () => {
    const el = video.current;
    if (!el || el.childElementCount > 0) return el;
    const source = window.matchMedia("(min-width: 768px)").matches
      ? film.wide
      : film.tall;
    el.preload = "auto";
    // A browser that cannot read the first goes on to the second.
    for (const [type, src] of [
      ["video/webm", source.webm],
      ["video/mp4", source.mp4],
    ] as const) {
      if (!src) continue;
      const file = document.createElement("source");
      file.type = type;
      file.src = src;
      el.append(file);
    }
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
    if (
      !box.current ||
      !clear.current ||
      typeof IntersectionObserver === "undefined" ||
      !mayStartItself()
    )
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
        if (!entry.isIntersecting) return;
        seen.disconnect();
        now.current.play();
      },
      { threshold: 0.5 }
    );
    near.observe(box.current);
    seen.observe(clear.current);
    return () => {
      near.disconnect();
      seen.disconnect();
    };
  }, []);

  // The line and the figures keep up with the film, frame by frame.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function follow() {
      const el = video.current;
      if (el && el.duration > 0) setAt(el.currentTime / el.duration);
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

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
        onEnded={() => setAt(1)}
      />
      <p id={`${id}-about`} className="sr-only">
        {about}
      </p>
      {children}
      <div ref={clear} className="route-flight-clear" />
      <div className="route-flight-foot">
        <div className="site-container">
          <p className="site-lede flex min-h-[2lh] max-w-[26em] items-end font-semibold md:min-h-0">
            {caption?.line}
          </p>
          <dl className="route-flight-figures">
            <div>
              <dt className="sr-only">Distance</dt>
              <dd className="site-figure">
                {point.km.toFixed(2)}
                <small> km</small>
              </dd>
            </div>
            <div>
              <dt className="sr-only">Time</dt>
              <dd>{formatClock(point.seconds)}</dd>
            </div>
            <div>
              <dt className="sr-only">Pace</dt>
              <dd>
                {formatClock(point.paceS)}
                <small> /km</small>
              </dd>
            </div>
            <div>
              <dt className="sr-only">Climb</dt>
              <dd>
                {Math.round(point.climbM)}
                <small> m climbed</small>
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
          <p className="site-small mt-2 flex flex-wrap items-center gap-x-1.5">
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
