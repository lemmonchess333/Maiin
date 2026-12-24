import { useState, type ReactNode } from "react";
import { Flag } from "lucide-react";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import { CHANGES, EASIER_PERCENT } from "@/website/data/changes";
import type { DayKey, SiteSession } from "@/website/data/types";
import { EXAMPLE, WEEK6, WEEK7 } from "@/website/home/facts";
import Choice, { type ChoiceOption } from "@/website/parts/Choice";
import TwoTone from "@/website/parts/TwoTone";
import WeekRow from "@/website/parts/WeekRow";

type Trouble = "missed" | "short" | "easier";
type Session = Pick<SiteSession, "kind" | "name" | "short" | "minutes">;

const { missed, short, easier } = CHANGES;
/** Thursday to the Monday after: the lift's own day and where it goes. */
const SPAN: readonly DayKey[] = ["thu", "fri", "sat", "sun"];
const DAYS = [
  ...WEEK6.days.filter((day) => SPAN.includes(day.key)),
  WEEK7.days[0],
];
const LIFT = DAYS[1].sessions[0];

/** Friday to Monday with that trouble in it. */
function rowFor(trouble: Trouble) {
  return DAYS.map((day): { key: DayKey; sessions: readonly Session[] } => {
    if (day.key === missed.from) {
      if (trouble === "missed")
        return {
          key: day.key,
          sessions: [
            { kind: "rest", name: "Missed", short: "Missed", minutes: 0 },
          ],
        };
      const cut = trouble === "short" ? short : easier;
      return {
        key: day.key,
        sessions: [{ ...LIFT, minutes: cut?.minutes ?? LIFT.minutes }],
      };
    }
    if (day.key === "mon" && trouble === "missed")
      return { key: day.key, sessions: [LIFT] };
    return { key: day.key, sessions: day.sessions };
  });
}

const OPTIONS: readonly ChoiceOption<Trouble>[] = [
  { value: "missed", title: "I missed Friday’s lift" },
  // The planner's own cut of this lift saves too little to tell
  // (`data/changes.ts`), and then there is nothing to show.
  ...(short
    ? [
        {
          value: "short" as const,
          title: `I only have ${String(short.minutes)} minutes`,
        },
      ]
    : []),
  { value: "easier", title: "I’m not feeling 100%" },
];

const ANSWERS: Record<Trouble, ReactNode> = {
  missed: (
    <TwoTone lead={`${missed.session} waits for ${missed.toDay}.`}>
      Lifts keep their order, so a missed one is next in line. Runs keep their
      dates.
    </TwoTone>
  ),
  short: short && (
    <TwoTone lead={`${short.session} in ${String(short.minutes)} minutes.`}>
      {short.dropped.length > 0 && `Without the ${short.dropped.join(", ")}. `}
      The plan itself doesn’t change.
    </TwoTone>
  ),
  easier: (
    <TwoTone lead="The same lifts, lighter.">
      Fewer sets and about {EASIER_PERCENT}% of the weight, today only, so{" "}
      {easier.minutesBefore} minutes come to {easier.minutes}. Next week carries
      on from where you were.
    </TwoTone>
  ),
};

/** What the plan does when a week goes wrong. */
export default function ComesUp() {
  const [trouble, setTrouble] = useState<Trouble>("missed");
  return (
    <section
      className="site-white site-section"
      aria-labelledby="comes-up-title"
    >
      <div className="site-container">
        <h2 id="comes-up-title" className="site-h2">
          Miss a lift and it waits for you
        </h2>
        <div className="comes-up">
          <div>
            <Choice
              label="What came up"
              options={OPTIONS}
              value={trouble}
              onChange={setTrouble}
            />
            <div className="comes-up-answer" aria-live="polite">
              {ANSWERS[trouble]}
            </div>
          </div>
          <div className="comes-up-week">
            <WeekRow
              week={{ days: rowFor(trouble) }}
              label="Thursday to Monday"
              moved={trouble === "missed" ? { to: "mon", days: 3 } : undefined}
            />
            <p className="comes-up-race">
              <Flag className="size-[20px] shrink-0" aria-hidden="true" />
              <span>
                <b>
                  Race day,{" "}
                  {formatWeekdayDayMonth(parseLocalDate(EXAMPLE.raceDate))}.
                </b>{" "}
                It doesn’t move.
              </span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
