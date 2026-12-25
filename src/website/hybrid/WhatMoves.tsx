import { useState, type ReactNode } from "react";
import { FACTS } from "@/website/data/facts";
import { inWords } from "@/website/home/facts";
import { FOUR_LIFTS, MISSED } from "@/website/hybrid/figures";
import type { HybridDay } from "@/website/hybrid/types";
import Choice, { type ChoiceOption } from "@/website/parts/Choice";
import TwoTone from "@/website/parts/TwoTone";
import WeekRow from "@/website/parts/WeekRow";
import { DAY_NAME } from "@/website/parts/weekDays";

type Trouble = "mon" | "thu" | "run";

/** "Upper A" stays on one line. */
const whole = (name: string) => name.replaceAll(" ", "\u00a0");
const named = <T extends (typeof MISSED)["mon"]>(lift: T): T => ({
  ...lift,
  session: whole(lift.session),
  ahead: whole(lift.ahead),
  waits: whole(lift.waits),
  nextWeek: whole(lift.nextWeek),
});
const mon = named(MISSED.mon);
const thu = named(MISSED.thu);
/** The day the lift itself lands on. */
const LANDS = mon.days.find((day) =>
  day.sessions.some((session) => session.name === MISSED.mon.session)
)!.key;
const HARD = FOUR_LIFTS.find((day) => day.sessions[0].kind === "hard")!;
const LONG = FOUR_LIFTS.findIndex((day) => day.sessions[0].kind === "long");
const EVE = DAY_NAME[FOUR_LIFTS[LONG - 1].key];
const LONG_DAY = DAY_NAME[FOUR_LIFTS[LONG].key];

const WEEKS: Record<Trouble, readonly HybridDay[]> = {
  mon: mon.days,
  thu: thu.days,
  run: FOUR_LIFTS.map((day) =>
    day === HARD
      ? {
          key: day.key,
          sessions: [
            { kind: "rest", name: "Missed", short: "Missed", minutes: 0 },
          ],
        }
      : day
  ),
};

const OPTIONS: readonly ChoiceOption<Trouble>[] = [
  { value: "mon", title: "I missed Monday’s lift" },
  { value: "thu", title: "I missed Thursday’s leg\u00a0day" },
  { value: "run", title: `I missed ${DAY_NAME[HARD.key]}’s run` },
];

const ANSWERS: Record<Trouble, ReactNode> = {
  mon: (
    <TwoTone size="big" lead={`${mon.session} moves to ${DAY_NAME[LANDS]}.`}>
      That pushes {mon.waits} on to {EVE}, the day before the long run, so{" "}
      {mon.ahead} takes {EVE} and the leg day waits for {DAY_NAME[mon.waitsFor]}
      . {mon.nextWeek} is first up next week.
    </TwoTone>
  ),
  thu: (
    <TwoTone
      size="big"
      lead={`${thu.waits} waits for ${DAY_NAME[thu.waitsFor]}.`}
    >
      {EVE} is the day before the long run, so {thu.ahead} keeps it and no leg
      day goes there. {thu.nextWeek} is first up next week.
    </TwoTone>
  ),
  run: (
    <TwoTone size="big" lead="Nothing else moves.">
      Runs keep their dates, so the long run is still on {LONG_DAY}.{" "}
      {DAY_NAME[HARD.key]}’s still counts if you run it a day late.
    </TwoTone>
  ),
};

/** A four-lift week with one session missed, laid out again by the app. */
export default function WhatMoves() {
  const [trouble, setTrouble] = useState<Trouble>("mon");
  return (
    <section className="site-section" aria-labelledby="moves-title">
      <div className="site-container">
        <h2 id="moves-title" className="site-h2">
          What moves, and what doesn’t
        </h2>
        <div className="what-moves">
          <Choice
            label="What was missed"
            options={OPTIONS}
            value={trouble}
            onChange={setTrouble}
          />
          <div aria-live="polite">{ANSWERS[trouble]}</div>
        </div>
        <WeekRow
          week={{ days: WEEKS[trouble] }}
          label="The rest of that week"
          moved={
            trouble === "run"
              ? undefined
              : { to: trouble === "mon" ? LANDS : thu.waitsFor, days: 3 }
          }
          className="hybrid-week"
        />
        <p className="site-lede mt-8 max-w-[34em] text-muted-foreground">
          After a half marathon the plan has nothing heavy for your legs for{" "}
          {inWords(FACTS.legFreeDays.half)} days, and after a marathon for{" "}
          {inWords(FACTS.legFreeDays.marathon)}.
        </p>
      </div>
    </section>
  );
}
