import { Suspense, useRef, type CSSProperties } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { formatClock } from "@/utils/formatters";
import { shows } from "@/website/claims";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { EXAMPLE, HARD_RUN, LIVE, sessionOn } from "@/website/home/facts";
import PlayAgain from "@/website/parts/PlayAgain";
import SportPhoto from "@/website/parts/SportPhoto";
import TwoTone from "@/website/parts/TwoTone";
import { usePlayOnce } from "@/website/parts/usePlayOnce";

const Voices = lazyRetry(() => import("@/website/home/Voices"));

const SECONDS = 8;
/** How far off the pace each second is, ending on it: a runner is never
 *  exactly on one. */
const WANDER = [6, 4, 5, 2, -3, -2, 1, 2, 0];
const BEATS = Array.from({ length: SECONDS }, (_, i) => (i + 1) * 1000);

/** The run screen's figures as the first repeat goes by, 8 seconds of it. */
function LiveRun() {
  const strip = useRef<HTMLDivElement>(null);
  const part = usePlayOnce(strip, { duration: SECONDS * 1000, beats: BEATS });
  const back = SECONDS - part.beat;
  const pace = LIVE.paceS + WANDER[part.beat];
  const [fast, slow] = LIVE.band;
  // The gauge runs as far past the band on each side as the band is wide.
  const width = slow - fast;
  const at = Math.min(1, Math.max(0, (pace - fast + width) / (3 * width)));
  return (
    <div ref={strip} className="live-run">
      <dl>
        <div>
          <dd className="site-figure">
            {(LIVE.km - back / LIVE.paceS).toFixed(2)}
          </dd>
          <dt>km</dt>
        </div>
        <div>
          <dd className="site-figure">{formatClock(LIVE.seconds - back)}</dd>
          <dt>time</dt>
        </div>
        <div className="text-running-strong">
          <dd className="site-figure">{formatClock(pace)}</dd>
          <dt>/km now</dt>
        </div>
      </dl>
      <div className="live-run-gauge">
        <span aria-hidden="true">
          <i />
          <u style={{ left: `${(at * 100).toFixed(1)}%` }} />
        </span>
        <div>
          <p>
            On pace from {formatClock(fast)} to {formatClock(slow)} /km
          </p>
          <PlayAgain part={part} />
        </div>
      </div>
    </div>
  );
}

/** The plan's session, stretch by stretch: as wide as it is long, as tall
 *  as it is fast. */
function SessionBars() {
  const steps = sessionOn("tue").steps ?? [];
  const paces = steps.map((step) => step.paceS);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const says: Record<string, string> = {
    warmup: "Warm-up",
    cooldown: "Cool-down",
  };
  return (
    <ol className="session-bars" aria-label="Today’s run, stretch by stretch">
      {steps.map((step, i) => {
        const hard = step.kind === "work";
        const share = (slowest - step.paceS) / (slowest - fastest || 1);
        return (
          <li
            key={i}
            data-kind={step.kind}
            style={
              {
                "--minutes": step.minutes,
                "--height": (0.36 + share * 0.64).toFixed(2),
              } as CSSProperties
            }
          >
            <i>
              {hard && (
                <>
                  <b>{formatClock(step.paceS)}</b>
                  {HARD_RUN.byDistance
                    ? `${String(step.km)} km`
                    : `${String(step.minutes)} min`}
                </>
              )}
            </i>
            {!hard && (
              <span className={step.kind === "rest" ? "sr-only" : undefined}>
                {says[step.kind] ?? "Recover"}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Tuesday: one race time sets the paces, and a voice calls them. */
export default function Tuesday() {
  const session = sessionOn("tue");
  const pace = formatClock(HARD_RUN.paceS);
  const cue = (session.steps?.find((step) => step.kind === "work")?.cue ?? "")
    // The app's cue is written for a voice, with a typewriter's apostrophe.
    .replaceAll("'", "’");
  return (
    <DayChapter day="tue" word="Tuesday" className="dark site-dark">
      <div className="site-container">
        <DayName word="Tuesday" tone="run">
          <b>{session.name}</b> {session.minutes} min, {session.km} km
        </DayName>
        <div className="tuesday">
          <div className="tuesday-words">
            <h3 className="site-h3">Your last race sets the pace</h3>
            <p className="site-lede mt-3 text-muted-foreground">
              A {EXAMPLE.race} in {EXAMPLE.tenK} makes today {pace} a kilometre,{" "}
              {HARD_RUN.words}. Easy runs, long runs and tempo runs come from
              the same time, and they move when you get faster.
            </p>
            <SessionBars />
          </div>
          <div className="tuesday-voices">
            {shows("voices") ? (
              <Suspense>
                <Voices cue={cue} />
              </Suspense>
            ) : (
              <TwoTone lead="Your phone’s voice calls the splits and the changes,">
                so it can stay in a pocket.
              </TwoTone>
            )}
          </div>
          <SportPhoto
            name="home-run-tempo"
            alt="A woman running hard down a dark alley."
            focus="50% 22%"
            sizes="(min-width: 1200px) 716px, 100vw"
            className="tuesday-photo"
          />
        </div>
        <LiveRun />
      </div>
    </DayChapter>
  );
}
