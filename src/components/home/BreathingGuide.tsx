import { useEffect, useId, useRef, useState } from "react";
import { Check, Images, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import IconButton from "@/components/ui/IconButton";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useWakeLock } from "@/hooks/useWakeLock";
import { haptic } from "@/lib/haptic";
import ridge from "@/assets/breathing/ridge.webp";
import slope from "@/assets/breathing/slope.webp";
import coast from "@/assets/breathing/coast.webp";
import mist from "@/assets/breathing/mist.webp";
import "./breathing.css";

const scenes = [
  { name: "Summit", image: ridge },
  { name: "Still lake", image: slope },
  { name: "Shoreline", image: coast },
  { name: "Sunrise", image: mist },
];

const MINUTE = 60_000;
const CYCLE = 10_000;
const INHALE = 4_000;
const ROUNDS = MINUTE / CYCLE;

type Clock = { elapsed: number; since: number | null };

function elapsedAt({ elapsed, since }: Clock, now: number) {
  return Math.min(MINUTE, elapsed + (since === null ? 0 : now - since));
}

/** A voluntary rest-day exercise. Closing it discards the clock. No workout,
 * streak credit, permission, account write or health record is involved. */
export default function BreathingGuide({ onClose }: { onClose: () => void }) {
  const title = useId();
  const dark = useIsDarkTheme();
  const reduced = useReducedMotion();
  const [chosen, setChosen] = useState<number | null>(null);
  const selected = chosen ?? (dark ? 0 : 1);
  const [picker, setPicker] = useState(false);
  const [clock, setClock] = useState<Clock>(() => ({
    elapsed: 0,
    since: performance.now(),
  }));
  const [seconds, setSeconds] = useState(0);
  const dial = useRef<HTMLDivElement>(null);
  const paused = clock.since === null;
  const done = seconds === MINUTE / 1000;
  const round = Math.min(ROUNDS, Math.floor(seconds / (CYCLE / 1000)) + 1);
  const inhale = (seconds * 1000) % CYCLE < INHALE;

  /* Nobody touches the screen while they breathe, and an iPhone locks after
     30 seconds by default, which paused the minute halfway. */
  const { request: keepAwake, release: letSleep } = useWakeLock({
    onNative: true,
  });
  const breathing = !paused && !done && !picker;
  useEffect(() => {
    if (breathing) void keepAwake();
    else void letSleep();
  }, [breathing, keepAwake, letSleep]);

  function pause() {
    const now = performance.now();
    setClock((old) => ({ elapsed: elapsedAt(old, now), since: null }));
  }

  useEffect(() => {
    if (picker) return;
    const paint = () => {
      const elapsed = elapsedAt(clock, performance.now());
      const phase = elapsed % CYCLE;
      const amount =
        phase < INHALE ? phase / INHALE : (CYCLE - phase) / (CYCLE - INHALE);
      const radius =
        reduced || elapsed === MINUTE
          ? 1
          : (1 - Math.cos(Math.PI * amount)) / 2;
      dial.current?.style.setProperty("--breath", String(radius));
      dial.current?.style.setProperty(
        "--arc",
        String((MINUTE - elapsed) / 1000)
      );
      setSeconds(Math.floor(elapsed / 1000));
      if (elapsed === MINUTE) window.clearInterval(interval);
    };
    const interval = window.setInterval(paint, reduced ? 250 : 60);
    paint();
    if (paused) window.clearInterval(interval);
    const hide = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.clearInterval(interval);
    };
  }, [clock, paused, reduced, picker]);

  function choose(index: number | null) {
    haptic("select");
    setChosen(index);
    setPicker(false);
  }
  function toggle() {
    haptic("light");
    if (done) {
      setSeconds(0);
      setClock({ elapsed: 0, since: performance.now() });
    } else if (paused) {
      setClock({ elapsed: clock.elapsed, since: performance.now() });
    } else pause();
  }

  return (
    <Dialog
      open
      labelledBy={title}
      onClose={picker ? () => setPicker(false) : onClose}
      className="dark max-h-dvh w-full max-w-lg rounded-none border-0 bg-stage p-0 text-stage-foreground sm:max-h-[94dvh] sm:rounded-3xl"
      tone="dark"
    >
      <div
        className="breathing-guide flex min-h-dvh flex-col gap-4 px-4 pb-[max(1rem,var(--safe-bottom))] pt-[max(1rem,var(--safe-top))] sm:min-h-[max(32rem,84dvh)]"
        style={{
          backgroundImage: `linear-gradient(to bottom, hsl(var(--stage) / 0.7), hsl(var(--stage) / 0.42) 45%, hsl(var(--stage) / 0.85)), url("${scenes[selected].image}")`,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={title} className="min-w-0 flex-1 text-h3 font-bold">
            {picker ? "Rest day scenery" : "Take a minute"}
          </h2>
          {!picker && (
            <IconButton
              icon={<Images />}
              variant="secondary"
              className="text-stage-foreground"
              aria-label="Change landscape"
              onClick={() => {
                pause();
                setPicker(true);
              }}
            />
          )}
          <IconButton
            variant="secondary"
            className="text-stage-foreground"
            aria-label={picker ? "Back to breathing" : "End breathing session"}
            icon={<X />}
            onClick={picker ? () => setPicker(false) : onClose}
          />
        </div>
        {picker ? (
          <>
            <div className="my-auto grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5em),1fr))] gap-3">
              {scenes.map(({ image, name }, i) => (
                <Button
                  variant="secondary"
                  key={name}
                  aria-pressed={selected === i}
                  className="flex-col overflow-hidden rounded-2xl p-0 text-stage-foreground"
                  onClick={() => choose(i)}
                >
                  <img
                    src={image}
                    alt=""
                    className="aspect-[5/4] max-h-[20dvh] w-full object-cover"
                  />
                  <span className="flex max-w-full items-center gap-1 px-2 pb-3 [overflow-wrap:anywhere]">
                    {name}
                    {selected === i && (
                      <Check className="size-4 shrink-0" aria-hidden="true" />
                    )}
                  </span>
                </Button>
              ))}
            </div>
            <Button
              fullWidth
              className="bg-stage-foreground text-stage hover:bg-stage-foreground/90"
              onClick={() => choose(null)}
            >
              Use the theme default
            </Button>
          </>
        ) : (
          <>
            <div className="flex flex-1 items-center justify-center">
              <div ref={dial} className="breathing-dial">
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} aria-hidden="true" />
                ))}
                <svg
                  aria-hidden="true"
                  className="absolute inset-0 size-full -rotate-90"
                  viewBox="0 0 240 240"
                  fill="none"
                  stroke="currentColor"
                >
                  <circle
                    cx="120"
                    cy="120"
                    r="117"
                    strokeWidth="1.5"
                    opacity=".25"
                  />
                  <circle
                    cx="120"
                    cy="120"
                    r="117"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    pathLength="60"
                    strokeDasharray="60"
                    style={{ strokeDashoffset: "var(--arc, 60)" }}
                  />
                </svg>
                <div
                  className="relative text-center"
                  role="status"
                  aria-atomic="true"
                >
                  <p className="text-h2 font-extrabold">
                    {done
                      ? "All done"
                      : paused
                        ? "Paused"
                        : inhale
                          ? "Breathe in"
                          : "Breathe out"}
                  </p>
                  <p className="mt-1 text-sm">
                    {done ? "6 rounds · 1 min" : `Round ${round} of ${ROUNDS}`}
                  </p>
                </div>
              </div>
            </div>
            {!done && (
              <p className="text-center">
                <span className="block text-h1 font-bold font-figure tabular-nums">
                  {seconds
                    ? `0:${String(60 - seconds).padStart(2, "0")}`
                    : "1:00"}
                </span>
                <span className="text-sm">remaining</span>
              </p>
            )}
            <div className="mt-3 space-y-1">
              <Button
                size="lg"
                fullWidth
                className="bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                onClick={done ? onClose : toggle}
                leftIcon={done ? undefined : paused ? <Play /> : <Pause />}
              >
                {done ? "Back to rest day" : paused ? "Resume" : "Pause"}
              </Button>
              <Button
                variant="ghost"
                className="text-stage-foreground hover:bg-stage-foreground/10"
                fullWidth
                onClick={done ? toggle : onClose}
              >
                {done ? "Another minute" : "End session"}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
