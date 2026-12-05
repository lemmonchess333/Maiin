import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, m, type PanInfo } from "framer-motion";
import { Check, Minus, MoreHorizontal, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useStartCountdown } from "@/hooks/useStartCountdown";
import { haptic } from "@/lib/haptic";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { cn } from "@/lib/utils";

/*
 * DEV/TEST-ONLY workout focus lab (owner, 5 December 2026). Not in
 * production builds; see the route gating in App.tsx.
 *
 * A mockup of the live lift as one exercise to a screen, for the owner to
 * set beside the session as it is: the drawing large, the set in display
 * figures with a step either side, the sets as a row of marks, and one
 * button that says what it will do ("Log set 2 · 35 kg × 8", then
 * "Next: Lat Pulldown", then "Finish workout"). A 3-2-1 opens the first
 * set, the rest takes the screen as a ring, and a swipe moves between
 * exercises. Every moment plays its haptic (`hapticPatterns.ts`). Nothing
 * here reads or writes an account: the session is a fixture.
 *
 * `?at=` opens it part-way, for captures: `countdown`, `set` (the second
 * set of the row), `rest`, `best` (a new best just logged), `next` (the
 * row's last set done), `done`.
 */

interface LabExercise {
  name: string;
  exerciseId: string;
  muscles: string;
  sets: number;
  weight: number;
  reps: number;
  step: number;
  /** The heaviest this many reps went last time, for the new best. */
  best: number;
  last: string;
  restSeconds: number;
}

const PULL_A: LabExercise[] = [
  {
    name: "Barbell Row",
    exerciseId: "barbell-row",
    muscles: "Back · Biceps",
    sets: 4,
    weight: 35,
    reps: 8,
    step: 2.5,
    best: 35,
    last: "Last time 35 kg × 8, 8, 8, 7",
    restSeconds: 120,
  },
  {
    name: "Lat Pulldown",
    exerciseId: "lat-pulldown",
    muscles: "Lats · Biceps",
    sets: 3,
    weight: 30,
    reps: 10,
    step: 2.5,
    best: 30,
    last: "Last time 30 kg × 10, 10, 9",
    restSeconds: 90,
  },
  {
    name: "Face Pull",
    exerciseId: "face-pulls",
    muscles: "Rear delts · Upper back",
    sets: 3,
    weight: 7.5,
    reps: 12,
    step: 1.25,
    best: 7.5,
    last: "Last time 7.5 kg × 12, 12, 12",
    restSeconds: 60,
  },
  {
    name: "Dumbbell Curl",
    exerciseId: "db-curl",
    muscles: "Biceps",
    sets: 3,
    weight: 8,
    reps: 10,
    step: 1,
    best: 8,
    last: "Last time 8 kg × 10, 10, 8",
    restSeconds: 60,
  },
];

interface LabSet {
  weight: number;
  reps: number;
  done: boolean;
}

type Phase = "ready" | "countdown" | "set" | "rest" | "done";

interface Rest {
  endsAt: number;
  total: number;
  /** What comes after it: the next set here, or the next exercise. */
  nextEx: number;
}

const fresh = (): LabSet[][] =>
  PULL_A.map((ex) =>
    Array.from({ length: ex.sets }, () => ({
      weight: ex.weight,
      reps: ex.reps,
      done: false,
    }))
  );

const kg = (n: number) =>
  Number.isInteger(n)
    ? String(n)
    : n.toFixed(n * 10 === Math.round(n * 10) ? 1 : 2);

const clock = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The state `?at=` opens on, so each step can be captured on its own. */
function openingState(at: string | null): {
  phase: Phase;
  ex: number;
  logs: LabSet[][];
  rest: Rest | null;
  best: string | null;
} {
  const logs = fresh();
  const tick = (ex: number, n: number, weight?: number) => {
    for (let i = 0; i < n; i++)
      logs[ex][i] = {
        ...logs[ex][i],
        done: true,
        ...(weight ? { weight } : {}),
      };
  };
  const now = Date.now();
  switch (at) {
    case "countdown":
      return { phase: "countdown", ex: 0, logs, rest: null, best: null };
    case "set":
      tick(0, 1);
      return { phase: "set", ex: 0, logs, rest: null, best: null };
    case "rest":
      tick(0, 1);
      return {
        phase: "rest",
        ex: 0,
        logs,
        rest: { endsAt: now + 94_000, total: 120, nextEx: 0 },
        best: null,
      };
    case "best":
      tick(0, 2, 37.5);
      logs[0][2].weight = 37.5;
      logs[0][3].weight = 37.5;
      return {
        phase: "rest",
        ex: 0,
        logs,
        rest: { endsAt: now + 118_000, total: 120, nextEx: 0 },
        best: "37.5 kg × 8",
      };
    case "next":
      tick(0, 4);
      return {
        phase: "rest",
        ex: 0,
        logs,
        rest: { endsAt: now + 71_000, total: 120, nextEx: 1 },
        best: null,
      };
    case "done":
      PULL_A.forEach((ex, i) => tick(i, ex.sets));
      return { phase: "done", ex: 3, logs, rest: null, best: null };
    default:
      return { phase: "ready", ex: 0, logs, rest: null, best: null };
  }
}

export default function WorkoutFocusLab() {
  const reduceMotion = useReducedMotion();
  const [opening] = useState(() =>
    openingState(new URLSearchParams(window.location.search).get("at"))
  );
  const [phase, setPhase] = useState<Phase>(opening.phase);
  const [exIdx, setExIdx] = useState(opening.ex);
  const [logs, setLogs] = useState<LabSet[][]>(opening.logs);
  const [rest, setRest] = useState<Rest | null>(opening.rest);
  const [best, setBest] = useState<string | null>(opening.best);
  const [direction, setDirection] = useState(1);
  const [startedAt] = useState(() => Date.now() - 14 * 60_000);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const countdown = useStartCountdown(() => {
    haptic("go");
    setPhase("set");
  });
  const begun = useRef(false);
  useEffect(() => {
    if (opening.phase === "countdown" && !begun.current) {
      begun.current = true;
      countdown.begin();
    }
  }, [opening.phase, countdown]);

  // The rest runs out: two firm pulses, and the next set is up.
  const restLeft = rest ? (rest.endsAt - now) / 1000 : 0;
  useEffect(() => {
    if (!rest || phase !== "rest" || restLeft > 0) return;
    haptic("restOver");
    endRest();
  });

  useEffect(() => {
    if (!best) return;
    const id = window.setTimeout(() => setBest(null), 4000);
    return () => window.clearTimeout(id);
  }, [best]);

  const ex = PULL_A[exIdx];
  const sets = logs[exIdx];
  const current = sets.findIndex((s) => !s.done);
  const set = current >= 0 ? sets[current] : sets[sets.length - 1];
  const nextEx = PULL_A.findIndex((_, i) => logs[i].some((s) => !s.done));
  const allDone = nextEx < 0;
  const doneSets = logs.flat().filter((s) => s.done).length;
  const totalSets = logs.flat().length;
  const volume = logs
    .flat()
    .filter((s) => s.done)
    .reduce((sum, s) => sum + s.weight * s.reps, 0);

  function goTo(index: number) {
    if (index < 0 || index >= PULL_A.length || index === exIdx) return;
    setDirection(index > exIdx ? 1 : -1);
    haptic("select");
    setExIdx(index);
  }

  function endRest() {
    const to = rest?.nextEx ?? exIdx;
    setRest(null);
    setPhase(allDone ? "done" : "set");
    if (to !== exIdx) {
      setDirection(1);
      setExIdx(to);
    }
  }

  function adjust(field: "weight" | "reps", by: number) {
    if (current < 0) return;
    haptic("select");
    setLogs((all) =>
      all.map((exSets, i) =>
        i !== exIdx
          ? exSets
          : exSets.map((s, j) =>
              // A change carries to the sets not yet done, as a lifter
              // moving the bar up means the rest of the sets too.
              j < current
                ? s
                : {
                    ...s,
                    [field]: Math.max(
                      field === "weight" ? 0 : 1,
                      Math.round((s[field] + by) * 100) / 100
                    ),
                  }
            )
      )
    );
  }

  function logSet() {
    if (current < 0) return;
    const logged = sets[current];
    const next = logs.map((exSets, i) =>
      i !== exIdx
        ? exSets
        : exSets.map((s, j) => (j === current ? { ...s, done: true } : s))
    );
    setLogs(next);
    // A best beats last time's and anything heavier done today.
    const bestSoFar = Math.max(
      ex.best,
      ...sets.filter((s) => s.done && s.reps >= ex.reps).map((s) => s.weight)
    );
    const isBest = logged.weight > bestSoFar && logged.reps >= ex.reps;
    if (isBest) setBest(`${kg(logged.weight)} kg × ${logged.reps}`);
    haptic(isBest ? "newBest" : "setLogged");
    const following = next.findIndex((exSets) => exSets.some((s) => !s.done));
    if (following < 0) {
      setPhase("done");
      haptic("finish");
      return;
    }
    const exerciseLeft = next[exIdx].some((s) => !s.done);
    setRest({
      endsAt: Date.now() + ex.restSeconds * 1000,
      total: ex.restSeconds,
      nextEx: exerciseLeft ? exIdx : following,
    });
    setPhase("rest");
  }

  function onSwipe(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) < 70 && Math.abs(info.velocity.x) < 400) return;
    goTo(exIdx + (info.offset.x < 0 ? 1 : -1));
  }

  const cutout = getFormArtCutout(ex.exerciseId);
  const elapsed = Math.floor((now - startedAt) / 1000);

  const action = (() => {
    if (phase === "ready")
      return {
        label: "Start workout",
        onClick: () => {
          setPhase("countdown");
          countdown.begin();
        },
      };
    if (phase === "countdown")
      return { label: "Go now", onClick: countdown.skip };
    if (phase === "rest")
      return {
        label:
          rest && rest.nextEx !== exIdx
            ? `Next: ${PULL_A[rest.nextEx].name}`
            : "Skip rest",
        onClick: endRest,
      };
    if (phase === "done")
      return { label: "Save workout", onClick: () => haptic("success") };
    if (current < 0)
      return allDone
        ? { label: "Finish workout", onClick: () => setPhase("done") }
        : {
            label: `Next: ${PULL_A[nextEx].name}`,
            onClick: () => goTo(nextEx),
          };
    return {
      label: (
        <span>
          Log set <span className="font-mono tabular-nums">{current + 1}</span>
          <span className="mx-1.5 text-background/50">·</span>
          <span className="font-mono tabular-nums">
            {kg(set.weight)} kg × {set.reps}
          </span>
        </span>
      ),
      onClick: logSet,
    };
  })();

  const slide = reduceMotion
    ? {}
    : {
        initial: { x: direction * 60, opacity: 0 },
        animate: { x: 0, opacity: 1 },
        exit: { x: direction * -60, opacity: 0 },
        transition: { type: "spring" as const, stiffness: 380, damping: 36 },
      };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background pt-[var(--safe-top)] safe-area-pb">
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
        {/* The bar: close, the session's clock, more. */}
        <div className="flex items-center justify-between px-2 pt-1">
          <IconButton
            variant="ghost"
            aria-label="Close workout"
            icon={<X className="size-5 text-muted-foreground" />}
          />
          <div className="text-center">
            <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
              Pull A
            </p>
            <p className="font-mono text-base font-semibold tabular-nums text-foreground">
              {clock(elapsed)}
            </p>
          </div>
          <IconButton
            variant="ghost"
            aria-label="Workout options"
            icon={<MoreHorizontal className="size-5 text-muted-foreground" />}
          />
        </div>

        {/* One segment an exercise, filling set by set; a tap goes there. */}
        <div
          className="flex gap-1.5 px-4 pt-2"
          role="tablist"
          aria-label="Exercises"
        >
          {PULL_A.map((e, i) => {
            const d = logs[i].filter((s) => s.done).length;
            return (
              <button
                key={e.exerciseId}
                role="tab"
                aria-selected={i === exIdx}
                aria-label={`${e.name}, ${d} of ${e.sets} sets done`}
                onClick={() => goTo(i)}
                className="flex h-11 flex-1 items-center"
              >
                <span
                  className={cn(
                    "relative h-1.5 w-full overflow-hidden rounded-full bg-foreground/10",
                    i === exIdx && "h-2"
                  )}
                >
                  <span
                    className="absolute inset-y-0 left-0 rounded-full bg-lifting transition-[width] duration-300"
                    style={{ width: `${(d / e.sets) * 100}%` }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <m.section
              key={exIdx}
              {...slide}
              drag={phase === "set" || phase === "ready" ? "x" : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.18}
              onDragEnd={onSwipe}
              aria-label={ex.name}
              className="absolute inset-0 flex flex-col px-5"
            >
              {/* The drawing, as large as the screen allows. */}
              <div className="relative flex min-h-0 flex-1 items-end justify-center pt-2">
                <div
                  aria-hidden="true"
                  className="absolute bottom-3 h-5 w-3/5 rounded-[50%] bg-foreground/[0.07] blur-md"
                />
                {cutout && (
                  <img
                    src={formArtCutoutUrl(cutout)}
                    alt=""
                    draggable={false}
                    className="relative max-h-full w-auto select-none object-contain"
                    style={{ maxWidth: "88%" }}
                  />
                )}
              </div>

              <div className="pt-3 text-center">
                <p className="text-small font-semibold text-muted-foreground">
                  <span className="font-mono tabular-nums">{exIdx + 1}</span> of{" "}
                  <span className="font-mono tabular-nums">
                    {PULL_A.length}
                  </span>
                  <span className="mx-1.5">·</span>
                  {ex.muscles}
                </p>
                <h1 className="mt-1 text-hero font-extrabold leading-tight tracking-tight text-foreground">
                  {ex.name}
                </h1>
              </div>

              {/* The sets: done, this one, to come. */}
              <ol aria-label="Sets" className="mt-4 flex justify-center gap-2">
                {sets.map((s, i) => (
                  <li
                    key={i}
                    className={cn(
                      "flex h-11 min-w-[3.25rem] items-center justify-center gap-1 rounded-full px-3 font-mono text-small font-semibold tabular-nums",
                      s.done
                        ? "bg-lifting/15 text-lifting-strong dark:text-lifting"
                        : i === current
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground"
                    )}
                  >
                    {s.done && (
                      <Check className="size-3.5" aria-hidden="true" />
                    )}
                    {kg(s.weight)}×{s.reps}
                  </li>
                ))}
              </ol>

              {/* This set, in figures, a step either side. */}
              <div className="mt-5 grid grid-cols-2 gap-3 pb-4">
                <Stepper
                  label="Weight"
                  value={kg(set.weight)}
                  unit="kg"
                  disabled={current < 0 || phase !== "set"}
                  onLess={() => adjust("weight", -ex.step)}
                  onMore={() => adjust("weight", ex.step)}
                />
                <Stepper
                  label="Reps"
                  value={String(set.reps)}
                  unit="reps"
                  disabled={current < 0 || phase !== "set"}
                  onLess={() => adjust("reps", -1)}
                  onMore={() => adjust("reps", 1)}
                />
              </div>
              <p className="pb-3 text-center text-small text-muted-foreground">
                {ex.last}
              </p>
            </m.section>
          </AnimatePresence>

          {/* 3, 2, 1 over the first set. */}
          <AnimatePresence>
            {phase === "countdown" && countdown.seconds !== null && (
              <m.div
                key="count"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                className="absolute inset-0 flex flex-col items-center justify-center bg-background/90 backdrop-blur-sm"
                onClick={countdown.skip}
              >
                <p className="text-small font-semibold uppercase tracking-wider text-muted-foreground">
                  {ex.name}
                </p>
                <AnimatePresence mode="popLayout">
                  <m.p
                    key={countdown.seconds}
                    initial={reduceMotion ? false : { scale: 1.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={reduceMotion ? undefined : { scale: 0.6, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 28 }}
                    className="ds-display-figure ds-display-countdown text-foreground"
                    style={{ "--display-scale": 1.6 } as CSSProperties}
                  >
                    {countdown.seconds}
                  </m.p>
                </AnimatePresence>
                <p className="mt-2 text-base text-muted-foreground">
                  Tap to go now
                </p>
              </m.div>
            )}
          </AnimatePresence>

          {/* The rest takes the screen: a ring, the time, what is next. */}
          <AnimatePresence>
            {phase === "rest" && rest && (
              <m.div
                key="rest"
                initial={reduceMotion ? false : { opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: 24 }}
                transition={{ type: "spring", stiffness: 340, damping: 34 }}
                className="absolute inset-0 flex flex-col items-center justify-center bg-background px-6"
              >
                <AnimatePresence>
                  {best && (
                    <m.p
                      key="best"
                      initial={
                        reduceMotion ? false : { opacity: 0, scale: 0.9 }
                      }
                      animate={{ opacity: 1, scale: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0 }}
                      className="mb-5 rounded-full bg-achievement-bg px-4 py-2 text-base font-bold text-achievement-strong dark:bg-achievement/15 dark:text-achievement"
                    >
                      New best ·{" "}
                      <span className="font-mono tabular-nums">{best}</span>
                    </m.p>
                  )}
                </AnimatePresence>
                <RestRing left={restLeft} total={rest.total} />
                <p className="mt-6 text-small font-semibold uppercase tracking-wider text-muted-foreground">
                  Up next
                </p>
                <p className="mt-1 text-h3 font-bold text-foreground">
                  {rest.nextEx !== exIdx ? (
                    PULL_A[rest.nextEx].name
                  ) : (
                    <>
                      Set{" "}
                      <span className="font-mono tabular-nums">
                        {current + 1}
                      </span>
                      <span className="mx-1.5 text-muted-foreground">·</span>
                      <span className="font-mono tabular-nums">
                        {kg(set.weight)} kg × {set.reps}
                      </span>
                    </>
                  )}
                </p>
                <div className="mt-6 flex gap-3">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      haptic("select");
                      setRest(
                        (r) =>
                          r && {
                            ...r,
                            endsAt: Math.max(Date.now(), r.endsAt - 15_000),
                          }
                      );
                    }}
                  >
                    −15 s
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      haptic("select");
                      setRest(
                        (r) =>
                          r && {
                            ...r,
                            endsAt: r.endsAt + 15_000,
                            total: r.total + 15,
                          }
                      );
                    }}
                  >
                    +15 s
                  </Button>
                </div>
              </m.div>
            )}
          </AnimatePresence>

          {/* Done: the session in three figures. */}
          <AnimatePresence>
            {phase === "done" && (
              <m.div
                key="done"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
                className="absolute inset-0 flex flex-col items-center justify-center bg-background px-6 text-center"
              >
                <p className="text-small font-semibold uppercase tracking-wider text-muted-foreground">
                  Pull A done
                </p>
                <p className="ds-display-figure ds-display-finish mt-2 text-foreground">
                  {Math.round(volume).toLocaleString("en-GB")}
                </p>
                <p className="mt-1 text-base text-muted-foreground">
                  kg lifted
                </p>
                <div className="mt-8 grid w-full max-w-xs grid-cols-2 gap-3">
                  <Figure value={clock(elapsed)} label="Time" />
                  <Figure value={`${doneSets}/${totalSets}`} label="Sets" />
                </div>
              </m.div>
            )}
          </AnimatePresence>
        </div>

        {/* The one button. */}
        <div className="px-4 pb-3 pt-2">
          <m.button
            type="button"
            onClick={action.onClick}
            whileTap={reduceMotion ? undefined : { scale: 0.97 }}
            className="flex h-16 w-full items-center justify-center rounded-2xl bg-foreground text-lg font-bold text-background shadow-[var(--ds-shadow-card)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {action.label}
          </m.button>
          <p className="mt-2 text-center text-micro text-muted-foreground">
            <span className="font-mono tabular-nums">{doneSets}</span> of{" "}
            <span className="font-mono tabular-nums">{totalSets}</span> sets
          </p>
        </div>
      </div>
    </div>
  );
}

function Stepper({
  label,
  value,
  unit,
  disabled,
  onLess,
  onMore,
}: {
  label: string;
  value: string;
  unit: string;
  disabled: boolean;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-card py-3 shadow-[var(--ds-shadow-card)]">
      <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p
        className="ds-display-figure leading-none text-foreground"
        style={
          { "--display-scale": value.length > 3 ? 0.5 : 0.62 } as CSSProperties
        }
      >
        {value}
      </p>
      <p className="text-small text-muted-foreground">{unit}</p>
      <div className="mt-2 flex gap-3">
        <IconButton
          variant="secondary"
          aria-label={`Less ${label.toLowerCase()}`}
          disabled={disabled}
          onClick={onLess}
          icon={<Minus className="size-5" />}
        />
        <IconButton
          variant="secondary"
          aria-label={`More ${label.toLowerCase()}`}
          disabled={disabled}
          onClick={onMore}
          icon={<Plus className="size-5" />}
        />
      </div>
    </div>
  );
}

function RestRing({ left, total }: { left: number; total: number }) {
  const r = 108;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="relative size-64">
      <svg
        viewBox="0 0 240 240"
        className="size-full -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="120"
          cy="120"
          r={r}
          fill="none"
          strokeWidth="10"
          className="stroke-foreground/10"
        />
        <circle
          cx="120"
          cy="120"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          className="stroke-lifting transition-[stroke-dashoffset] duration-300 ease-linear"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - share)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
          Rest
        </p>
        <p
          role="timer"
          aria-label={`${Math.ceil(left)} seconds of rest left`}
          className="ds-display-figure text-foreground"
          style={{ "--display-scale": 0.7 } as CSSProperties}
        >
          {clock(left)}
        </p>
      </div>
    </div>
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-card px-4 py-3 shadow-[var(--ds-shadow-card)]">
      <p className="font-figure text-h2 font-extrabold tabular-nums text-foreground">
        {value}
      </p>
      <p className="text-small text-muted-foreground">{label}</p>
    </div>
  );
}
