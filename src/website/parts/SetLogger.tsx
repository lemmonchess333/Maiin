import "./SetLogger.css";
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { Check, RotateCcw } from "lucide-react";
import { clsx } from "clsx";
import type { SiteExercise } from "@/website/data/types";
import { useInBrowser } from "@/website/parts/useInBrowser";
import type { SetLog } from "@/website/parts/useSetLog";

/** The app's own order: a rep at a time to the top of the range, then more
 *  weight. Which of the two came next is read from the printed week. */
function whatNext(now: SiteExercise, next: SiteExercise, when: string) {
  const target = `${when}, ${String(next.sets)}\u00a0×\u00a0${String(next.reps)} at ${String(next.kg)}\u00a0kg.`;
  if (next.kg > now.kg)
    return `${target} The reps are there, so the bar goes up.`;
  return next.reps > now.reps
    ? `${target} Reps go up first, then the weight.`
    : target;
}

/**
 * One lift of the app's workout log, as it is on the phone: each set beside
 * what was done last time, a button that logs the next one, and what the
 * app plans once they are all done. The visitor can press it.
 *
 *   const card = useRef(null);
 *   const log = useSetLog(card, exercise.sets);
 *   <SetLogger ref={card} log={log} … />
 *
 * `children` stand under the button: the plates (`PlateBar`).
 */
export default function SetLogger({
  ref,
  exercise,
  next,
  when = "Next time",
  log,
  picture,
  heading: Heading = "h4",
  children,
  className,
}: {
  ref?: Ref<HTMLDivElement>;
  exercise: SiteExercise;
  /** The same lift the next time it comes round. */
  next: SiteExercise;
  /** When that is: "Next Monday". */
  when?: string;
  log: SetLog;
  /** The lift's drawing, from `public/form-art`. */ picture?: string;
  /** Its level under the page's own headings. */
  heading?: "h3" | "h4";
  children?: ReactNode;
  className?: string;
}) {
  const { sets, logged } = log;
  const scripted = useInBrowser();
  const done = logged >= sets;
  // The button and "Start the sets again" take each other's place, so the
  // focus goes to the one that is there: a hidden one would drop it.
  const logButton = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  const press = (button: HTMLButtonElement, act: () => void) => {
    hadFocus.current = document.activeElement === button;
    act();
  };
  useEffect(() => {
    if (!hadFocus.current) return;
    hadFocus.current = false;
    (done ? again : logButton).current?.focus({ preventScroll: true });
  }, [done, logged]);
  const weight = exercise.kg > 0 ? String(exercise.kg) : "Body";
  return (
    <div ref={ref} className={clsx("site-card set-log", className)}>
      <div className="mb-4 flex items-center gap-3">
        {picture && (
          <img
            src={picture}
            alt=""
            width={48}
            height={48}
            loading="lazy"
            className="size-[48px] rounded-[14px] bg-muted object-contain"
          />
        )}
        <Heading className="min-w-0 flex-1 text-xl font-bold">
          {exercise.name}
        </Heading>
        <p className="text-lg text-muted-foreground">
          {exercise.sets} × {exercise.reps}
        </p>
      </div>
      <table>
        <caption className="sr-only">
          An example session: {exercise.name}, set by set
        </caption>
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col">Last time</th>
            <th scope="col">kg</th>
            <th scope="col">Reps</th>
            <th scope="col">
              <span className="sr-only">Done</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: sets }, (_, i) => (
            <tr
              key={i}
              data-done={i < logged ? "" : undefined}
              data-now={i === logged ? "" : undefined}
            >
              <th scope="row">{i + 1}</th>
              <td>
                {exercise.last?.[i] === undefined
                  ? "–"
                  : exercise.lastKg
                    ? `${String(exercise.lastKg)} × ${String(exercise.last[i])}`
                    : `${String(exercise.last[i])} reps`}
              </td>
              <td>{weight}</td>
              <td>{exercise.reps}</td>
              <td>
                <span className="set-log-tick">
                  <Check
                    className="size-[18px]"
                    strokeWidth={3}
                    aria-hidden="true"
                  />
                </span>
                <span className="sr-only">
                  {i < logged ? "Done" : "Not yet"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="set-log-foot">
        <button
          ref={logButton}
          type="button"
          className="site-button w-full"
          onClick={(event) => press(event.currentTarget, log.log)}
          data-off={done ? "" : undefined}
        >
          Log set {Math.min(logged + 1, sets)}
        </button>
        <div
          className="flex items-start justify-between gap-3 px-1"
          data-off={done ? undefined : ""}
        >
          <p
            className="text-base text-muted-foreground"
            aria-live={log.taken ? "polite" : "off"}
          >
            {done && (
              <>
                <b className="font-semibold text-foreground">
                  All{" "}
                  {["", "one", "two", "three", "four", "five"][sets] ?? sets}{" "}
                  done.
                </b>{" "}
                {whatNext(exercise, next, when)}
              </>
            )}
          </p>
          <button
            ref={again}
            type="button"
            aria-label="Start the sets again"
            className={clsx(
              "-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-[14px] text-muted-foreground",
              !scripted && "invisible"
            )}
            onClick={(event) => press(event.currentTarget, log.restart)}
          >
            <RotateCcw className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}
