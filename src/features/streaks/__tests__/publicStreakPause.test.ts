// @vitest-environment node
/**
 * Being ill or hurt does not show on the streak other people read (D2).
 *
 * The public profile holds a count and the day it is kept through, and any
 * signed-in person can read both. A pause takes the plan's days off, so the
 * day kept through ran a week ahead of today every day someone was ill, and a
 * count that stood still while its day moved on would say the same. So the
 * public streak is worked out as if nothing had been said: here one person
 * says they are ill and their twin, who logs the same days, says nothing, and
 * what a stranger reads of the two is the same on every day.
 */
import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { streakMoment } from "@/lib/postMoments";
import { quietDays, type StreakPlan } from "../restDays";
import {
  computePublicStreak,
  computeStreakState,
  publicStreakAcross,
  type PublicStreak,
  type StreakAnchor,
} from "../useStreaks";

type Day = "rest" | "lift" | "run" | "both";
const week = (...types: Day[]) => types.map((type, day) => ({ day, type }));
const START = "2026-09-07"; // a Monday
const key = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(START), n));
const weekday = (n: number) => parseLocalDate(key(n)).getDay();

const SCHEDULES: Record<string, Day[]> = {
  "three lifts": ["rest", "lift", "rest", "lift", "rest", "lift", "rest"],
  "one lift": ["rest", "lift", "rest", "rest", "rest", "rest", "rest"],
  "runs only": ["run", "rest", "run", "rest", "run", "rest", "rest"],
  "lifts and runs": ["run", "lift", "run", "lift", "run", "rest", "rest"],
};

/** What strangers read, day by day, over `days` days: the profile, and what
 *  the post of a session done that day says of the streak. */
function publicDays(
  schedule: Day[],
  logs: (n: number) => boolean,
  stateOn: (n: number) => ProgramState | null,
  days = 60
) {
  let anchor: StreakAnchor | null = null;
  let longest = 0;
  let stored: PublicStreak | null = null;
  const logged = new Set<string>();
  return Array.from({ length: days }, (_, n) => {
    const today = key(n);
    const plan: StreakPlan = {
      profile: { weekSchedule: week(...schedule) },
      startKey: START,
      programState: stateOn(n),
    };
    const now = parseLocalDate(today);
    const { rest, held } = quietDays(plan, START, today, today);
    // The post is built as the session is saved, before its day counts.
    const across = logs(n)
      ? publicStreakAcross(
          logged,
          { anchor, shown: stored },
          today,
          today,
          plan,
          rest
        )
      : null;
    if (logs(n)) logged.add(today);
    const shown = computePublicStreak(
      logged,
      { anchor, longest, shown: stored },
      today,
      plan,
      rest
    );
    stored = shown.store;
    const own = computeStreakState(logged, anchor, now, rest, held);
    anchor = own.anchor ?? anchor;
    longest = Math.max(longest, own.live.streak, anchor?.streak ?? 0);
    const { current, longest: best, through } = shown;
    return { today, current, best, through, post: streakMoment(across) };
  });
}

const FROM = 24;
const BETTER = 40;
/** Off from day 24 to day 40, `kind` said on the first. */
const paused =
  (kind: "ill" | "stopped") =>
  (n: number): ProgramState | null => {
    if (n < FROM) return null;
    const off = { from: key(FROM), until: key(BETTER) };
    return (n < BETTER
      ? {
          runDays: [],
          runPlan: { pause: { kind, since: key(FROM), askedWeek: key(21) } },
        }
      : {
          runDays: [],
          runsOff: [{ ...off, ...(kind === "ill" && { lifts: true }) }],
        }) as unknown as ProgramState;
  };

describe("the public streak of someone ill or hurt", () => {
  for (const [name, schedule] of Object.entries(SCHEDULES))
    for (const kind of ["ill", "stopped"] as const)
      it(`${name}, ${kind}: reads as it does for someone who said nothing`, () => {
        const plannedToTrain = (n: number) => schedule[weekday(n)] !== "rest";
        for (const logs of [
          // Nothing while it lasts, then back to it.
          (n: number) => plannedToTrain(n) && (n < FROM || n >= BETTER),
          // A meal logged every day through it.
          () => true,
          // Never back.
          (n: number) => plannedToTrain(n) && n < FROM,
        ]) {
          const said = publicDays(schedule, logs, paused(kind));
          expect(said).toEqual(publicDays(schedule, logs, () => null));
        }
      });

  it("names no milestone on a post that the days off were kept for", () => {
    // Every day logged up to day 29, ill for ten, then back: the person's own
    // streak goes from 29 to 30, and a post that said "30-day streak" beside
    // a public streak of 1 said how long they had been ill.
    const from = 29;
    const back = 39;
    const ill = (n: number): ProgramState | null =>
      n < from
        ? null
        : ({
            runDays: [],
            ...(n < back
              ? {
                  runPlan: {
                    pause: {
                      kind: "ill",
                      since: key(from),
                      askedWeek: key(28),
                    },
                  },
                }
              : {
                  runsOff: [{ from: key(from), until: key(back), lifts: true }],
                }),
          } as unknown as ProgramState);
    const days = publicDays(
      Array.from({ length: 7 }, () => "lift"),
      (n) => n < from || n >= back,
      ill
    );
    expect(days[back]).toMatchObject({ current: 1, best: 29, post: null });
    expect(days[13].post).toEqual({ kind: "streak", days: 14 });
    expect(days[back + 6].post).toEqual({ kind: "streak", days: 7 });
  });

  it("keeps the longest it had before, and counts on from the return", () => {
    const schedule = SCHEDULES["three lifts"];
    const logs = (n: number) =>
      schedule[weekday(n)] !== "rest" && (n < FROM || n >= BETTER);
    const days = publicDays(schedule, logs, paused("ill"));
    expect(days[FROM - 1].current).toBe(FROM);
    // Longer than the grace covers, so the streak others see has ended.
    expect(days[BETTER - 1].current).toBe(0);
    const last = days.at(-1)!;
    expect(last.current).toBeLessThan(FROM);
    expect(last.best).toBeGreaterThanOrEqual(FROM);
  });
});
