import "./WeekRow.css";
import type { CSSProperties, ReactNode } from "react";
import { clsx } from "clsx";
import type { DayKey, SiteSession } from "@/website/data/types";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";

interface RowDay {
  key: DayKey;
  sessions: readonly Pick<SiteSession, "kind" | "name" | "short" | "minutes">[];
}

/** "3 × 2K at 10K pace" and "Easy 40 min, strides": the part a phone's row
 *  has room for, and the rest. An easy run's minutes stand beside it. */
function nameOf(name: string): [lead: string, rest: string] {
  const plain = name.replace(/^Easy \d+ min/, "Easy run");
  const cut = plain.search(/ at |, /);
  return cut < 0 ? [plain, ""] : [plain.slice(0, cut), plain.slice(cut)];
}

function SessionName({
  session,
}: {
  session: Pick<SiteSession, "kind" | "name" | "short">;
}) {
  if (session.kind === "rest") return <b>{session.short}</b>;
  const [lead, rest] = nameOf(session.name);
  return (
    <b>
      {lead}
      {rest && <span className="week-row-rest">{rest}</span>}
    </b>
  );
}

/** A session this long fills its column, so a week can be set beside
 *  another. A week with a longer one is drawn against that. */
const FULL_MINUTES = 90;

/**
 * A week of the plan, Monday to Sunday, every session to one scale: as tall
 * as it is long on a wide page, as wide as it is long on a phone. Takes any
 * printed week (`data/`). `children` stand under it: what the week adds up
 * to.
 *
 * It takes any run of days, five of them say. `moved` slides the session on
 * one day in from the day it left, as it changes.
 */
export default function WeekRow({
  week,
  label,
  moved,
  children,
  className,
}: {
  week: { days: readonly RowDay[] };
  /** What the week is, read out: "Week 6 of a 10K plan". */
  label: string;
  /** Where a session has landed, and how many days back it was. */
  moved?: { to: DayKey; days: number };
  children?: ReactNode;
  className?: string;
}) {
  const full = Math.max(
    FULL_MINUTES,
    ...week.days.map((day) =>
      day.sessions.reduce((sum, session) => sum + session.minutes, 0)
    )
  );
  return (
    <div
      className={clsx("site-card week-row", className)}
      style={{ "--days": week.days.length } as CSSProperties}
    >
      <ol aria-label={label}>
        {week.days.map((day) => (
          <li key={day.key}>
            <span className="week-row-day">
              <span aria-hidden="true">{DAY_SHORT[day.key]}</span>
              <span className="sr-only">{DAY_NAME[day.key]}</span>
            </span>
            <span className="week-row-slot">
              {day.sessions.map((session) => (
                <span
                  key={session.name}
                  className="week-row-session"
                  data-kind={session.kind}
                  data-moved={moved?.to === day.key ? "" : undefined}
                  style={
                    {
                      "--long": (session.minutes / full).toFixed(3),
                      "--from": moved?.days,
                    } as CSSProperties
                  }
                >
                  <SessionName session={session} />
                  {session.minutes > 0 && (
                    <span className="week-row-minutes">
                      {session.minutes} min
                    </span>
                  )}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      {children && <div className="px-1 pt-4 pb-1">{children}</div>}
    </div>
  );
}
