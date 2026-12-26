import "./GhostRace.css";
import { useRef, type CSSProperties } from "react";
import { formatClock } from "@/utils/formatters";
import { AI_VOICES } from "@/website/copy";
import { EXAMPLE_RUN } from "@/website/home/exampleRun";
import PlayAgain from "@/website/parts/PlayAgain";
import { usePlayOnce } from "@/website/parts/usePlayOnce";
import VoiceClip from "@/website/parts/VoiceClip";
import streets1920 from "@/website/running/art/ghost-streets-1920.webp";
import streets960 from "@/website/running/art/ghost-streets-960.webp";
import lottie from "@/website/running/art/lottie-ghost.mp3?no-inline";
import { RIVERSIDE } from "@/website/running/art/routes";

/** The clip's loudness from start to end: "8K. Pace 6:52. 8 seconds ahead of
 *  last time.", cut from the app's own recordings (`src/assets/coach/`). */
const PEAKS = [
  0.88, 0.76, 0.23, 0.33, 0.42, 0.2, 0.01, 0, 0, 0.62, 1, 0.4, 0.27, 0.02, 0.01,
  0.01, 0, 0.22, 0.74, 0.38, 0.79, 0.51, 0.66, 0.58, 0.33, 0.02, 0, 0, 0.36,
  0.81, 0.42, 0.59, 0.88, 0.73, 0.57, 0.86, 0.46, 0.98, 0.45, 0.34, 0.4, 0.27,
  0.01, 0,
];

/** Seconds ahead of the last run as the stretch goes by, one a second, the
 *  kilometre's mark being the last. */
const GAPS = [2, 3, 3, 4, 5, 5, 6, 7, 8];
const SECONDS = GAPS.length - 1;
const BEATS = Array.from({ length: SECONDS }, (_, i) => (i + 1) * 1000);

const SPLIT = EXAMPLE_RUN.splits[7];
const SPLIT_AT = EXAMPLE_RUN.splits
  .slice(0, 8)
  .reduce((sum, split) => sum + split.paceS, 0);

/** The last run on the same route, beside this one: 700 m of the example
 *  run by the river, in eight seconds, once. */
export default function GhostRace() {
  const box = useRef<HTMLDivElement>(null);
  const part = usePlayOnce(box, { duration: SECONDS * 1000, beats: BEATS });
  const share = part.beat / SECONDS;
  const km = RIVERSIDE.fromKm + (RIVERSIDE.metres / 1000) * share;
  const gap = GAPS[part.beat];
  const behind = (gap / SPLIT.paceS) * 1000;
  const along = (metres: number): CSSProperties => ({
    offsetPath: `path("${RIVERSIDE.raced}")`,
    offsetDistance: `${((metres / RIVERSIDE.metres) * 100).toFixed(2)}%`,
  });
  const you = RIVERSIDE.metres * share;
  return (
    <section
      id="ghost"
      aria-labelledby="ghost-title"
      className="dark site-dark ghost"
    >
      <div ref={box} className="ghost-map" aria-hidden="true">
        <img
          src={streets960}
          srcSet={`${streets960} 960w, ${streets1920} 1920w`}
          sizes="(min-width: 768px) 100vw, 180vw"
          alt=""
          loading="lazy"
          decoding="async"
        />
        <svg
          viewBox={RIVERSIDE.viewBox}
          preserveAspectRatio="xMidYMid slice"
          data-playing={part.phase === "playing" ? "" : undefined}
        >
          <path className="ghost-route" d={RIVERSIDE.route} />
          <g className="ghost-last" style={along(Math.max(0, you - behind))}>
            <circle r="8" />
            <text y="34">Last time</text>
          </g>
          <g className="ghost-you" style={along(you)}>
            <circle r="10" />
            <text y="-22">You</text>
          </g>
        </svg>
      </div>
      <div className="site-container ghost-words">
        <div>
          <h2 id="ghost-title" className="site-h2">
            Race the last time you ran here
          </h2>
          <p className="site-lede mt-4 max-w-[28em]">
            On a route you’ve run before, your last run or your best one runs
            beside you. The gap is live, and it’s read out each kilometre.
          </p>
        </div>
        <div className="ghost-foot">
          <dl>
            <div className="ghost-gap">
              <dd>{gap} s</dd>
              <dt>ahead of last time</dt>
            </div>
            <div>
              <dd>{km.toFixed(2)}</dd>
              <dt>km</dt>
            </div>
            <div>
              <dd>
                {formatClock(
                  SPLIT_AT -
                    (1 - share) * SPLIT.paceS * (RIVERSIDE.metres / 1000)
                )}
              </dd>
              <dt>time</dt>
            </div>
          </dl>
          <div className="ghost-voice">
            <VoiceClip
              src={lottie}
              peaks={PEAKS}
              who="Lottie"
              about="at the eighth kilometre"
              words={`8K. Pace ${formatClock(SPLIT.paceS)}. ${String(GAPS[SECONDS])} seconds ahead of last time.`}
            />
          </div>
        </div>
        <div className="site-small mt-2 flex flex-wrap items-center justify-between gap-x-8 text-muted-foreground">
          <p>
            Example run. {AI_VOICES} Map{" "}
            <a
              href="https://openfreemap.org"
              className="underline underline-offset-4"
            >
              OpenFreeMap
            </a>{" "}
            © OpenMapTiles, data from{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              className="underline underline-offset-4"
            >
              OpenStreetMap
            </a>
            .
          </p>
          <PlayAgain part={part} />
        </div>
      </div>
    </section>
  );
}
