import { useState, type ReactNode } from "react";
import {
  EASIER_PERCENT,
  LIFT_CHANGES,
  LIFT_WEEK,
} from "@/website/data/changes";
import type { SiteChange } from "@/website/data/types";
import { listed } from "@/website/home/facts";
import SoreJoint from "@/website/lifting/SoreJoint";
import Choice, { type ChoiceOption } from "@/website/parts/Choice";
import TwoTone from "@/website/parts/TwoTone";
import { DAY_NAME } from "@/website/parts/weekDays";

type Trouble = "missed" | "short" | "easier";

const { missed, short, easier } = LIFT_CHANGES;
const DAY = DAY_NAME[missed.from];
const BEFORE = LIFT_WEEK.days.find((day) => day.key === missed.from)!
  .sessions[0];

const OPTIONS: readonly ChoiceOption<Trouble>[] = [
  // The app's cut can save too little to tell (`data/changes.ts`).
  ...(short ? [{ value: "short" as const, title: "I’m short on time" }] : []),
  { value: "easier", title: "I’m not feeling 100%" },
  { value: "missed", title: `I missed ${DAY}’s lift` },
];

const ANSWERS: Record<Trouble, ReactNode> = {
  short: short && (
    <TwoTone
      lead={`${String(short.minutesBefore)} minutes come to ${String(short.minutes)}.`}
    >
      The main lifts stay
      {short.dropped.length > 0 &&
        ` and the ${listed(short.dropped).toLowerCase()} goes`}
      . Today only: the plan itself doesn’t change.
    </TwoTone>
  ),
  easier: (
    <TwoTone lead="The same lifts, lighter.">
      Fewer sets and about {EASIER_PERCENT}% of the weight, so{" "}
      {easier.minutesBefore} minutes come to {easier.minutes}. The next session
      carries on from where you were.
    </TwoTone>
  ),
  missed: (
    <TwoTone lead={`It waits for ${missed.toDay}.`}>
      Lifts keep their order, so a missed one is next in line and nothing is
      skipped.
    </TwoTone>
  ),
};

/** Every lift of the day as planned: a lighter day drops none. */
const PLANNED = easier.exercises.map((ex) => ({
  ...ex,
  sets: ex.setsBefore,
  kg: ex.kgBefore,
}));

function rowsFor(change: SiteChange | null) {
  return PLANNED.map((ex) => {
    const now = change?.exercises.find((other) => other.id === ex.id);
    if (!change) return { ...ex, dropped: false, less: false };
    return now
      ? { ...now, dropped: false, less: now.sets < ex.sets || now.kg < ex.kg }
      : { ...ex, dropped: true, less: false };
  });
}

/** One session, and what the app does to it when the day goes wrong. */
export default function ComesUp() {
  const [trouble, setTrouble] = useState<Trouble>(short ? "short" : "easier");
  const change =
    trouble === "short" ? short : trouble === "easier" ? easier : null;
  return (
    <section className="site-section" aria-labelledby="changes-title">
      <div className="site-container">
        <h2 id="changes-title" className="site-h2 max-w-[16em]">
          Short on time, or working around a sore joint
        </h2>
        <div className="lift-changes">
          <div>
            <Choice
              label="What came up"
              options={OPTIONS}
              value={trouble}
              onChange={setTrouble}
            />
            <div className="mt-5 px-1 md:min-h-[116px]" aria-live="polite">
              {ANSWERS[trouble]}
            </div>
          </div>
          <div className="site-card lift-day">
            <div className="lift-day-head">
              <p>
                <span className="text-muted-foreground">
                  {trouble === "missed" ? missed.toDay : DAY}
                </span>
                <b className="site-session">{missed.session}</b>
              </p>
              <p className="lift-day-minutes">
                <b>{change?.minutes ?? BEFORE.minutes}</b> min
              </p>
            </div>
            <span className="lift-day-long" aria-hidden="true">
              <i
                style={{
                  scale: `${((change?.minutes ?? BEFORE.minutes) / BEFORE.minutes).toFixed(3)} 1`,
                }}
              />
            </span>
            <ul>
              {rowsFor(change).map((row) => (
                <li key={row.id} data-dropped={row.dropped ? "" : undefined}>
                  <span>{row.name}</span>
                  {row.dropped ? (
                    <span>Left out</span>
                  ) : (
                    <span data-less={row.less ? "" : undefined}>
                      {row.sets} × {row.reps}
                      {row.kg > 0 && ` at ${String(row.kg)} kg`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <SoreJoint />
    </section>
  );
}
