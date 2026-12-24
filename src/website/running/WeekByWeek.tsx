import "./WeekByWeek.css";
import type { CSSProperties } from "react";
import { Plus } from "lucide-react";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth, formatDuration } from "@/utils/formatters";
import type { SitePlan, SiteSession } from "@/website/data/types";
import { DAY_NAME } from "@/website/parts/weekDays";

/** "30 min, 4.3 km, 6:31 to 7:20 /km" */
function inWords(session: SiteSession): string {
  if (session.kind === "rest") return "";
  if (session.kind === "race") return `${session.line} predicted`;
  return [
    formatDuration(session.minutes * 60),
    session.km !== undefined && `${String(session.km)} km`,
    // A lift's line and a long run's are their minutes again.
    session.line !== `${String(session.minutes)} min` &&
      session.line.toLowerCase(),
  ]
    .filter(Boolean)
    .join(", ");
}

const count = (n: number, one: string) =>
  `${String(n)} ${n === 1 ? one : `${one}s`}`;

/** The plan again as words, a week to a fold: what a reader, a search
 *  engine and a printer can use without pressing sixty buttons. */
export default function WeekByWeek({ plan }: { plan: SitePlan }) {
  const most = Math.max(...plan.plan.map((week) => week.km));
  return (
    <section aria-labelledby="weeks-title" className="site-white site-section">
      <div className="site-container week-by-week">
        <div>
          <h2 id="weeks-title" className="site-h2">
            Week by week
          </h2>
          <p className="site-lede mt-4 max-w-[24em] text-muted-foreground">
            Every session, with its sets, its weights and its pace.
          </p>
        </div>
        <div>
          {plan.plan.map((week) => (
            <details key={week.week} open={week.week === 1}>
              <summary>
                <b>Week {week.week}</b>
                <span className="week-fold-date">
                  {formatDayMonth(parseLocalDate(week.start))}
                </span>
                <i
                  aria-hidden="true"
                  style={
                    { "--km": (week.km / most).toFixed(3) } as CSSProperties
                  }
                />
                <span className="week-fold-km">{week.km} km</span>
                <Plus className="size-[20px]" aria-hidden="true" />
              </summary>
              <p className="week-fold-sum">
                {count(week.runs, "run")} in{" "}
                {formatDuration(week.runMinutes * 60)}
                {week.lifts > 0 && (
                  <>
                    , {count(week.lifts, "lift")} in{" "}
                    {formatDuration(week.liftMinutes * 60)}
                  </>
                )}
              </p>
              <dl>
                {week.days.map(({ key, sessions: [session] }) => (
                  <div key={key} data-kind={session.kind}>
                    <dt>{DAY_NAME[key]}</dt>
                    <dd>
                      <b>{session.name}</b>
                      {session.kind !== "rest" && (
                        <span>{inWords(session)}</span>
                      )}
                      {session.exercises && (
                        <span>
                          {session.exercises
                            .map(
                              (lift) =>
                                `${lift.name} ${String(lift.sets)}\u00a0×\u00a0${String(lift.reps)}${lift.seconds ? " s" : ""}${lift.kg > 0 ? ` at ${String(lift.kg)}\u00a0kg` : ""}`
                            )
                            .join(", ")}
                          .
                        </span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
