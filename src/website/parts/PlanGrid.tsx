import "./PlanGrid.css";
import {
  Fragment,
  useId,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth } from "@/utils/formatters";
import type { DayKey, SitePlan } from "@/website/data/types";
import { raceIn } from "@/website/home/facts";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import { inTwo } from "@/website/running/sessionWords";

/** One session of a plan, by its week and its day. */
export interface PlanPlace {
  week: number;
  day: DayKey;
}

const DAYS = Object.keys(DAY_SHORT) as DayKey[];

/**
 * A whole plan, first week to race day: a table with a row a week and a
 * column a day, every session a button. One of them is chosen; Tab reaches
 * that one and the arrow keys go from session to session, so sixty buttons
 * are one stop.
 *
 * `detail` says more about the chosen session. Up to 1024px it opens under
 * its week, inside the table; wider, the page draws it beside the table and
 * the row here is hidden.
 */
export default function PlanGrid({
  plan,
  selected,
  onSelect,
  detail,
}: {
  plan: SitePlan;
  selected: PlanPlace;
  onSelect: (place: PlanPlace) => void;
  detail?: ReactNode;
}) {
  const table = useRef<HTMLTableElement>(null);
  const hint = useId();
  const most = Math.max(...plan.plan.map((week) => week.km));

  const trains = (week: number, day: DayKey) =>
    plan.plan[week - 1]?.days.find((d) => d.key === day)?.sessions[0].kind !==
    "rest";

  const move = (event: KeyboardEvent, from: PlanPlace) => {
    const step = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    }[event.key];
    if (!step) return;
    event.preventDefault();
    let week = from.week;
    let day = DAYS.indexOf(from.day);
    // On past the days with nothing planned, to the next session that way.
    do {
      week += step[0];
      day += step[1];
      if (week < 1 || week > plan.weeks || day < 0 || day > 6) return;
    } while (!trains(week, DAYS[day]));
    onSelect({ week, day: DAYS[day] });
    table.current
      ?.querySelector<HTMLButtonElement>(
        `[data-cell="${String(week)}.${DAYS[day]}"]`
      )
      ?.focus();
  };

  return (
    <div className="site-card plan-grid">
      <table ref={table}>
        <caption className="sr-only">
          Every session of {plan.weeks === 8 ? "an" : "a"} {plan.weeks}-week{" "}
          {raceIn(plan.race)} plan, a row for each week.
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="plan-week-word">Week</span>
            </th>
            {DAYS.map((day) => (
              <th key={day} scope="col">
                <span aria-hidden="true">{DAY_SHORT[day]}</span>
                <span className="sr-only">{DAY_NAME[day]}</span>
              </th>
            ))}
            <th scope="col" className="plan-km">
              Running
            </th>
          </tr>
        </thead>
        <tbody>
          {plan.plan.map((week) => (
            <Fragment key={week.week}>
              <tr>
                <th scope="row">
                  <b>
                    <span className="sr-only">Week </span>
                    {week.week}
                  </b>{" "}
                  <span className="plan-date">
                    {formatDayMonth(parseLocalDate(week.start))}
                  </span>
                </th>
                {week.days.map(({ key, sessions: [session] }) => {
                  if (session.kind === "rest")
                    return (
                      <td key={key}>
                        <span className="plan-cell" data-kind="rest">
                          <span className="sr-only">Rest</span>
                        </span>
                      </td>
                    );
                  const chosen =
                    selected.week === week.week && selected.day === key;
                  const [top, under] = inTwo(session.short);
                  return (
                    <td key={key}>
                      <button
                        type="button"
                        className="plan-cell"
                        data-kind={session.kind}
                        data-cell={`${String(week.week)}.${key}`}
                        aria-pressed={chosen}
                        aria-describedby={chosen ? hint : undefined}
                        tabIndex={chosen ? 0 : -1}
                        onClick={() => onSelect({ week: week.week, day: key })}
                        onKeyDown={(event) =>
                          move(event, { week: week.week, day: key })
                        }
                      >
                        <span className="sr-only">
                          {session.name}
                          {session.minutes > 0 &&
                            `, ${String(session.minutes)} min`}
                        </span>
                        <span aria-hidden="true" className="plan-cell-name">
                          <span>{top}</span> <span>{under}</span>
                        </span>
                      </button>
                    </td>
                  );
                })}
                <td className="plan-km">
                  <i
                    aria-hidden="true"
                    style={
                      { "--km": (week.km / most).toFixed(3) } as CSSProperties
                    }
                  />
                  {week.km} km
                </td>
              </tr>{" "}
              {detail && selected.week === week.week && (
                <tr className="plan-detail">
                  <td colSpan={8}>{detail}</td>
                </tr>
              )}
              {plan.free === "first-week" && week.week === 1 && (
                <tr className="plan-pro">
                  <td colSpan={8}>
                    <span>
                      <b>Part of Pro from here.</b> Race day stays free.
                    </span>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p id={hint} className="plan-hint site-small">
        The arrow keys move from session to session.
      </p>
    </div>
  );
}
