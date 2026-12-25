import "./HeroWeek.css";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Check } from "lucide-react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import type {
  DayKey,
  PlanKey,
  SiteExercise,
  SiteSession,
} from "@/website/data/types";
import SiteLink from "@/website/chrome/SiteLink";
import SportPhoto from "@/website/parts/SportPhoto";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import route from "@/website/home/art/route.svg?no-inline";
import type { SitePhotoName } from "@/website/photos";

type HeroSession = Pick<
  SiteSession,
  "kind" | "name" | "short" | "line" | "minutes" | "sets"
> & { exercises?: readonly SiteExercise[] };

export interface HeroPlanWeek {
  week: number;
  days: readonly { key: DayKey; sessions: readonly HeroSession[] }[];
}

interface Picture {
  name: SitePhotoName;
  focus: string;
}

/** Each day's photograph, so a day keeps its picture as the race changes. */
const LIFT: Partial<Record<DayKey, Picture>> = {
  mon: { name: "home-legs-back-squat", focus: "50% 24%" },
  fri: { name: "home-push-dumbbell-press", focus: "46% 42%" },
};
const RUN: Record<DayKey, Picture> = {
  mon: { name: "home-run-city-night", focus: "50% 24%" },
  tue: { name: "home-run-tempo", focus: "34% 26%" },
  wed: { name: "home-run-street-crew", focus: "30% 58%" },
  thu: { name: "home-run-city-night", focus: "50% 24%" },
  fri: { name: "home-run-night-crew", focus: "36% 30%" },
  sat: { name: "home-run-long-forest", focus: "50% 22%" },
  sun: { name: "home-run-long-forest", focus: "50% 22%" },
};
const REST: Partial<Record<DayKey, Picture>> = {
  sun: { name: "home-rest-laugh", focus: "58% 30%" },
};

function pictureOf(key: DayKey, kind: SiteSession["kind"]): Picture {
  if (kind === "rest")
    return REST[key] ?? { name: "home-rest-coffee", focus: "62% 24%" };
  if (kind === "lift")
    return LIFT[key] ?? { name: "home-pull-pull-up", focus: "50% 40%" };
  return RUN[key];
}

/** The order the days are laid in: lifts, then runs, then rest. */
const TURN = { lift: 0, easy: 2, hard: 2, long: 2, race: 2, rest: 5 } as const;

const sportOf = (kind: SiteSession["kind"]) =>
  kind === "lift" ? "lift" : kind === "rest" ? "rest" : "run";

/** A session's name on its card: "3 × 2K at 10K pace" is "3 × 2K" there,
 *  and its pace stands under it. */
const titleOf = (session: HeroSession) =>
  session.name
    .split(/ at |, /)[0]
    // "Long 10 km" breaks after its first word, never inside its distance.
    .replace(/(\d) (?=(?:km|min)$)/, "$1\u00a0");

/** What an open day says under its name: a line or two of the plan, and one
 *  thing from the app. */
function openDay(
  key: DayKey,
  session: HeroSession,
  foodLeft: string
): ReactNode {
  const lead = session.exercises?.[0];
  if (session.kind === "lift" && lead) {
    const more = lead.lastKg ? lead.kg - lead.lastKg : 0;
    return (
      <>
        <b>
          {lead.name.replace(/^Barbell /, "")} {lead.sets} × {lead.reps} at{" "}
          {lead.kg} kg
        </b>
        {key === "fri"
          ? `${session.line}, then dinner. ${foodLeft} ${CALORIE_UNIT} left`
          : more > 0
            ? `${String(more)} kg more than last ${DAY_NAME[key]}`
            : session.line}
        {key === "mon" && (
          <span className="hero-set">
            <span>1</span>
            <span>{lead.kg} kg</span>
            <span>{lead.reps} reps</span>
            <i>
              <Check className="size-[16px]" strokeWidth={3} />
            </i>
          </span>
        )}
      </>
    );
  }
  if (session.kind === "lift")
    return (
      <>
        <b>{session.line}</b>
        {session.sets} sets
      </>
    );
  if (session.kind === "easy")
    return (
      <>
        <b>{session.line}</b>
        Slow enough to talk
      </>
    );
  if (session.kind === "long")
    return (
      <>
        <b>{session.line}</b>
        Easy, all of it
        <img
          src={route}
          alt=""
          width={3953}
          height={2224}
          loading="lazy"
          decoding="async"
          className="hero-route"
        />
      </>
    );
  if (session.kind === "rest")
    return (
      <>
        <b>{key === "sun" ? "Your weekly review" : "It’s in the plan"}</b>
        {session.line}
      </>
    );
  return (
    <>
      <b>{session.line}</b>
      {session.minutes} min in all
    </>
  );
}

/**
 * Week 6 of a plan across the top of Home. Each day is a link to its place
 * on the page, which tells the 10K week, or for another race to that
 * plan's own page (`to`). On a wide page one day is open, Monday first and then the
 * one under the pointer or the focus; on a phone Monday is the cover and
 * the rest are rows.
 */
export default function HeroWeek({
  plan,
  week,
  label,
  to,
  foodLeft,
  swapped,
}: {
  plan: PlanKey;
  week: HeroPlanWeek;
  /** "Week 6 of a 10K plan" */
  label: string;
  /** The plan's page, for a week this page does not tell. */
  to?: string;
  /** Friday's kcal left, grouped. */
  foodLeft: string;
  /** The race has been changed, so the days swap and are not laid out. */
  swapped: boolean;
}) {
  const [open, setOpen] = useState<DayKey>("mon");
  let turn = 0;
  const order = new Map(
    week.days
      .map((day) => ({ key: day.key, kind: day.sessions[0].kind }))
      .sort((a, b) => TURN[a.kind] - TURN[b.kind])
      .map(({ key }) => [key, turn++] as const)
  );
  return (
    <ol
      className="hero-week"
      aria-label={label}
      data-swapped={swapped ? "" : undefined}
    >
      {week.days.map((day, i) => {
        const [session, second] = day.sessions;
        const picture = pictureOf(day.key, session.kind);
        const line =
          day.key === "fri" && session.kind === "lift"
            ? "Then dinner"
            : day.key === "sun" && session.kind === "rest"
              ? "Your weekly review"
              : session.line;
        const name = second
          ? `${session.name} and ${second.name}`
          : session.name;
        const card = (
          <>
            <span className="sr-only">
              {DAY_NAME[day.key]}, {name}
              {session.minutes > 0 && `, ${String(session.minutes)} min`}
              {to && ". The whole plan"}
            </span>
            <SportPhoto
              name={picture.name}
              alt=""
              focus={picture.focus}
              tint={
                session.kind === "lift"
                  ? "lift"
                  : session.kind === "rest"
                    ? undefined
                    : "run"
              }
              priority={i === 0}
              sizes={
                i === 0
                  ? "(min-width: 1200px) 392px, 100vw"
                  : "(min-width: 1200px) 392px, (min-width: 768px) 33vw, 180px"
              }
            />
            <span className="hero-day-name" aria-hidden="true">
              {DAY_SHORT[day.key]}
              <span>{DAY_NAME[day.key].slice(3)}</span>
            </span>
            <span className="hero-day-words" aria-hidden="true">
              <span className="hero-day-short">
                <span className="site-session">
                  {titleOf(session)}
                  {second && ` + ${titleOf(second)}`}
                </span>
                <span className="hero-day-line">{line}</span>
              </span>
              <span className="hero-day-more">
                <span className="site-session">{titleOf(session)}</span>
                <span className="hero-day-detail">
                  {openDay(day.key, session, foodLeft)}
                </span>
              </span>
            </span>
          </>
        );
        return (
          <li
            key={`${plan}-${day.key}`}
            className="hero-day"
            data-sport={sportOf(session.kind)}
            data-first={i === 0 ? "" : undefined}
            data-open={open === day.key ? "" : undefined}
            style={{ "--turn": order.get(day.key), "--at": i } as CSSProperties}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setOpen(day.key);
            }}
            onFocus={() => setOpen(day.key)}
          >
            {to ? (
              <SiteLink to={to}>{card}</SiteLink>
            ) : (
              <a href={`#${DAY_NAME[day.key].toLowerCase()}`}>{card}</a>
            )}
          </li>
        );
      })}
    </ol>
  );
}
