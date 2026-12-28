import { useId, useRef, useState } from "react";
import { WEEK7, listed, sessionOn } from "@/website/home/facts";
import type { SiteExercise } from "@/website/data/types";
import { drawing, thumb } from "@/website/lifting/thumbs";
import SetLogger from "@/website/parts/SetLogger";
import { useSetLog } from "@/website/parts/useSetLog";

const TODAY = sessionOn("mon");
const LIFTS = TODAY.exercises!;
const NEXT = WEEK7.days[0].sessions[0].exercises!;
/** The bench press: Home's Monday logs the squat. */
const FIRST = LIFTS[1];

/** What last time was, for the row: "Last time 35 kg, 12, 12, 12 and 12". */
function lastTime({ last = [], lastKg }: SiteExercise) {
  const same = last.every((reps) => reps === last[0]);
  const reps = same
    ? `${String(last.length)} × ${String(last[0])}`
    : listed(last);
  return lastKg ? `${reps} at ${String(lastKg)} kg` : `${reps} reps`;
}

const target = ({ sets, reps, kg }: SiteExercise) =>
  `${String(sets)} × ${String(reps)}${kg ? ` at ${String(kg)} kg` : ""}`;

/** One whole session of the plan: choose a lift and log it. */
export default function TheSession() {
  const name = useId();
  const [lift, setLift] = useState(FIRST);
  const card = useRef<HTMLDivElement>(null);
  const log = useSetLog(card, lift.sets);
  const next = NEXT.find((ex) => ex.id === lift.id)!;
  return (
    <section className="site-section" aria-labelledby="session-title">
      <div className="site-container lift-session">
        <div className="lift-session-words">
          <h2 id="session-title" className="site-h2">
            Every session starts from your last
          </h2>
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
            This is {TODAY.name} on a Monday: {TODAY.sets} sets, about{" "}
            {TODAY.minutes} min. Each lift opens on what you did last time, with
            today’s weight and reps worked out from it.
          </p>
          <fieldset className="lift-picks">
            <legend className="sr-only">Choose a lift to log</legend>
            {LIFTS.map((ex) => (
              <label key={ex.id} className="lift-pick">
                <input
                  type="radio"
                  name={name}
                  value={ex.id}
                  checked={ex.id === lift.id}
                  onChange={() => {
                    setLift(ex);
                    log.restart();
                  }}
                />
                <img
                  src={thumb(ex.id)}
                  alt=""
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                />
                <span className="min-w-0">
                  <b>{ex.name}</b>{" "}
                  <span className="text-muted-foreground">
                    Last time {lastTime(ex)}
                  </span>
                </span>{" "}
                <span className="lift-pick-today">{target(ex)}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="site-lavender lift-stage">
          <img
            key={lift.id}
            src={drawing(lift.id)}
            alt=""
            width={640}
            height={640}
            loading="lazy"
            decoding="async"
            className="lift-stage-drawing"
          />
          <SetLogger
            ref={card}
            exercise={lift}
            next={next}
            when="Next Monday"
            log={log}
            heading="h3"
            className="lift-stage-log"
          >
            <p className="site-small px-1 text-muted-foreground">
              An example session.
            </p>
          </SetLogger>
        </div>
      </div>
    </section>
  );
}
