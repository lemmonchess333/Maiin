import { useRef } from "react";
import muscles from "@/website/home/art/muscles.svg?no-inline";
import { HOME_MUSCLES, MUSCLES } from "@/website/data/muscles";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { NEXT_MONDAY, PLATES, listed, sessionOn } from "@/website/home/facts";
import LiftFigure from "@/website/parts/LiftFigure";
import PlateBar from "@/website/parts/PlateBar";
import SetLogger from "@/website/parts/SetLogger";
import TwoTone from "@/website/parts/TwoTone";
import { useSetLog } from "@/website/parts/useSetLog";

const AXIS = Math.max(...HOME_MUSCLES.map((m) => m.to)) * 1.12;
const share = (sets: number) => `${((sets / AXIS) * 100).toFixed(1)}%`;

const named = (of: typeof MUSCLES) =>
  listed(of.map((muscle) => muscle.name.toLowerCase()));
const MAP_SAYS = `A front and a back view of the body. Dark purple for main work: ${named(MUSCLES.filter((m) => m.main > 0))}. Light purple for helping work: ${named(MUSCLES.filter((m) => m.main === 0 && m.helping > 0))}.`;

/** Monday: the log starts from last week's, and the bar goes up. */
export default function Monday() {
  const session = sessionOn("mon");
  const squat = session.exercises![0];
  const card = useRef<HTMLDivElement>(null);
  const log = useSetLog(card, squat.sets);
  return (
    <DayChapter day="mon" word="Monday" className="monday">
      <div className="site-container monday-column">
        <div className="site-lavender monday-stage">
          <DayName word="Monday" tone="lift" className="monday-name">
            <b>{session.name}</b> {session.minutes} min, {session.sets} sets
          </DayName>
          <LiftFigure rep={log.rep} className="monday-figure" />
          <div className="monday-words">
            <h3 className="site-h3">Every set starts from your last one</h3>
            <p className="mt-3 text-muted-foreground text-pretty">
              Last Monday was {listed(squat.last!)} at {squat.lastKg} kg, the
              top of the range. So today the bar goes up to {squat.kg} and the
              reps come back to {squat.reps}. Tropos works that out, and your
              warm-up sets with it.
            </p>
          </div>
          <SetLogger
            ref={card}
            exercise={squat}
            next={NEXT_MONDAY}
            when="Next Monday"
            log={log}
            className="monday-log"
          >
            <PlateBar perSide={PLATES.perSide} bar={PLATES.barKg} />
            <p className="site-small mt-2 text-muted-foreground">
              An example session.
            </p>
          </SetLogger>
        </div>
        <div className="site-card monday-muscles">
          <div className="muscle-map">
            <img
              src={muscles}
              alt={MAP_SAYS}
              width={703}
              height={1006}
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="min-w-0">
            <TwoTone size="big" lead="See what each muscle has had this week.">
              The map marks main work and helping work, and sets every muscle
              against its own weekly range.
            </TwoTone>
            <ul className="muscle-bars">
              {HOME_MUSCLES.map((muscle) => (
                <li key={muscle.id}>
                  <b>{muscle.name}</b>
                  <span>
                    {muscle.sets} sets{" "}
                    <span className="text-muted-foreground">
                      of {muscle.from} to {muscle.to}
                    </span>
                  </span>
                  <span className="muscle-bar" aria-hidden="true">
                    <i
                      style={{
                        left: share(muscle.from),
                        width: share(muscle.to - muscle.from),
                      }}
                    />
                    <u
                      style={{ left: share(muscle.sets) }}
                      data-low={muscle.reads === "low" ? "" : undefined}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </DayChapter>
  );
}
