/**
 * A Circle's week: what its card says of everyone in it, and the viewer's
 * own week counted on their phone.
 *
 * Each member's week is on their place in the Circle, counted by the server
 * from their saved sessions (`functions/lib/circleWeeks.js`): the days they
 * ran or lifted and how many sessions they had planned, and nothing else of
 * their training. The viewer's own is counted here instead, from the
 * sessions on the phone, so the session they have just saved is in it with
 * no signal and before the server has seen it. Both counts are the same
 * (`circleWeek.cross.test.ts`).
 *
 * The Circle's figure is everyone's sessions against everyone's plans,
 * "13 of 17". It is never a ranking: members stand in the order they
 * joined, and no one's count is set against another's.
 *
 * No Firestore and no React.
 */
import type { SportKind } from "@/lib/sharedWeeks";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { runsOffInWeek } from "@/lib/runPause";
import { isSharedEligible } from "@/lib/runStatsEligibility";
import { isNotThisWeek, plannedAgain } from "@/lib/scheduledRunStatus";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { trainingWeek, type TrainingWeekInput } from "@/lib/trainingWeek";
import { weekDays } from "@/lib/weekRuns";
import { formatWeekday } from "@/utils/formatters";
import {
  DAY_SESSIONS_MAX,
  PLANNED_MAX,
  type CircleStatus,
  type CircleWeek,
  type GoalSpaceEvent,
  type GoalSpaceMember,
} from "./goalSpaceTypes";

/** What the viewer's own week is counted from: as `trainingWeek`, with the
 *  profile's weekly run target, which a runner with no plan is counted
 *  against. */
export type OwnCircleWeekInput = Omit<TrainingWeekInput, "profile"> & {
  profile:
    | (NonNullable<TrainingWeekInput["profile"]> &
        NonNullable<Parameters<typeof getWeeklyRunTarget>[0]>)
    | null
    | undefined;
};

/** The sessions the week asks for: the plan's, or for someone running with
 *  no plan the runs a week they set themselves, unless the runs are off. A
 *  week whose runs were all taken out asks for none of them, and is not a
 *  week without a plan. */
function plannedSessions(input: OwnCircleWeekInput): number {
  const plannedOn = (programState: OwnCircleWeekInput["programState"]) =>
    trainingWeek({ ...input, programState, workouts: [], runs: [] });
  const { lifts, runs } = plannedOn(input.programState);
  const plannedLifts = lifts.planned ?? 0;
  if (runs.planned !== null) return plannedLifts + runs.planned;
  const state = input.programState;
  const unskipped = plannedOn({
    ...state,
    runDays: (state?.runDays ?? []).map((day) =>
      isNotThisWeek(day) ? plannedAgain(day) : day
    ),
  });
  const noPlan =
    unskipped.runs.planned === null && !runsOffInWeek(state, input.weekKey);
  return plannedLifts + (noPlan ? getWeeklyRunTarget(input.profile) : 0);
}

/** The viewer's own week, as the server will count it once their sessions
 *  reach it. */
export function ownCircleWeek(input: OwnCircleWeekInput): CircleWeek {
  const runs = input.runs.filter(isSharedEligible);
  const days = weekDays(input.weekKey);
  const held = (sessions: readonly unknown[]) =>
    Math.min(sessions.length, DAY_SESSIONS_MAX);
  return {
    weekKey: input.weekKey,
    lifts: days.map((day) =>
      held(input.workouts.filter((w) => w.date === day))
    ),
    runs: days.map((day) => held(runs.filter((run) => run.day === day))),
    planned: Math.min(plannedSessions(input), PLANNED_MAX),
  };
}

/** Whether anyone's week is not this one yet, so the server is asked to
 *  bring the Circle's weeks up to date: the first look in a new week, or
 *  someone who has just joined. */
export function weeksAreBehind(
  members: readonly GoalSpaceMember[],
  today: string
): boolean {
  const weekKey = localWeekKey(parseLocalDate(today));
  return members.some(
    (m) => m.sharesWeek !== false && (m.week?.weekKey ?? "") < weekKey
  );
}

/** One member's line in the Circle's card. */
export interface CircleMemberRow {
  uid: string;
  name: string;
  photoURL: string | null;
  isYou: boolean;
  /** What each day held, Monday first; null on a day of nothing. */
  days: (SportKind | null)[];
  /** The days in words, for a reader who cannot see the marks. */
  daysSpoken: string;
  /** One short line: what they did today, asked for, or have to do. */
  note: string;
  /** The note is an ask of the Circle, and is drawn to be noticed. */
  asks: boolean;
  /** Whether the viewer can cheer them, has today, or has no reason to. */
  cheer: "offer" | "sent" | null;
}

/** One cell of the Circle's bar: a session done, or one still planned. */
export type CircleBarCell = "run" | "lift" | "planned";

export interface CircleWeekView {
  /** Sessions done and sessions planned by everyone whose days show. A
   *  session over someone's plan counts as done and planned, so the figure
   *  never reads "5 of 4". */
  done: number;
  planned: number;
  /** A cell a session, in the order the week's days came, then the planned
   *  ones left. */
  bar: CircleBarCell[];
  rows: CircleMemberRow[];
  /** Where today is in the week, Monday 0. */
  todayIndex: number;
  /** Who the viewer can cheer now. */
  cheerable: string[];
  /** Whether the viewer has cheered someone today and has nobody left to. */
  allCheered: boolean;
  /** The day in one line, for the Circle's row: who trained today, or who
   *  asked for a push. Null on a quiet day. */
  headline: string | null;
}

const kindOf = (lifts: number, runs: number): SportKind | null =>
  lifts > 0 && runs > 0 ? "both" : lifts > 0 ? "lift" : runs > 0 ? "run" : null;

const DID_TODAY: Record<SportKind, string> = {
  run: "Ran today",
  lift: "Lifted today",
  both: "Trained today",
};

const DID: Record<SportKind, string> = {
  run: "ran",
  lift: "lifted",
  both: "ran and lifted",
};

/** What a friend is called in a line with no room for the whole name. */
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

const sum = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0);

/** "Ran Monday, lifted Wednesday", or what there is to say of none. */
function spokenDays(days: readonly (SportKind | null)[], weekKey: string) {
  const monday = parseLocalDate(weekKey);
  const said = days.flatMap((kind, i) =>
    kind ? [`${DID[kind]} ${formatWeekday(addLocalDays(monday, i))}`] : []
  );
  if (said.length === 0) return "No sessions yet this week";
  const line = said.join(", ");
  return line[0].toUpperCase() + line.slice(1);
}

function noteFor({
  isYou,
  hidden,
  week,
  status,
  today,
}: {
  isYou: boolean;
  hidden: boolean;
  week: CircleWeek | null;
  status: CircleStatus | null;
  today: SportKind | null;
}): string {
  if (status === "push") return isYou ? "Want a push" : "Wants a push";
  if (hidden) return "Days not shown";
  if (today) return DID_TODAY[today];
  if (status === "easy") return "Easy week";
  if (status === "on_track") return "On track";
  if (!week) return "";
  const done = sum(week.lifts) + sum(week.runs);
  if (week.planned === 0) return done > 0 ? `${done} done` : "";
  return done > 0
    ? `${done} of ${Math.max(done, week.planned)} done`
    : `${week.planned} planned`;
}

/**
 * The Circle's card: its figure and bar, and a row for each member. The
 * viewer comes first, then the rest in the order given (as they joined).
 * `members` are the ones to draw, so someone across a block is already out
 * of them and of every figure.
 */
export function circleWeekView({
  members,
  events,
  viewerUid,
  ownWeek,
  today,
}: {
  members: readonly GoalSpaceMember[];
  /** The Circle's events, whose cheers say who has been cheered today. */
  events: readonly GoalSpaceEvent[];
  viewerUid: string;
  /** The viewer's own, counted on the phone; the server's until it is. */
  ownWeek: CircleWeek | null;
  today: string;
}): CircleWeekView {
  const weekKey = localWeekKey(parseLocalDate(today));
  const todayIndex = weekDays(weekKey).indexOf(today);
  const cheeredToday = new Set(
    events
      .filter(
        (e) =>
          e.kind === "cheered" &&
          e.id === cheerId(e.uid, today) &&
          e.supporterIds.includes(viewerUid)
      )
      .map((e) => e.uid)
  );
  const inOrder = [
    ...members.filter((m) => m.uid === viewerUid),
    ...members.filter((m) => m.uid !== viewerUid),
  ];
  const people = inOrder.map((member) => {
    const isYou = member.uid === viewerUid;
    const hidden = member.sharesWeek === false;
    const stored = isYou ? (ownWeek ?? member.week) : member.week;
    // A week that is not this one says nothing of this one: an older copy
    // until the server moves it on, or a later one for someone whose Monday
    // has already come.
    const week =
      !hidden && stored && stored.weekKey === weekKey ? stored : null;
    const days = weekDays(weekKey).map((_, i) =>
      week ? kindOf(week.lifts[i], week.runs[i]) : null
    );
    const status =
      member.status?.weekKey === weekKey ? member.status.value : null;
    const trained = days[todayIndex];
    const asks = status === "push";
    const cheer =
      isYou || !(trained || asks || cheeredToday.has(member.uid))
        ? null
        : cheeredToday.has(member.uid)
          ? ("sent" as const)
          : ("offer" as const);
    const row: CircleMemberRow = {
      uid: member.uid,
      name: isYou ? "You" : member.displayName,
      photoURL: member.photoURL,
      isYou,
      days,
      daysSpoken: hidden ? "Days not shown" : spokenDays(days, weekKey),
      note: noteFor({ isYou, hidden, week, status, today: trained }),
      asks,
      cheer,
    };
    return { row, week, trained };
  });

  const weeks = people.flatMap(({ week }) => (week ? [week] : []));
  const bar: CircleBarCell[] = [];
  for (let day = 0; day < 7; day++)
    for (const week of weeks) {
      bar.push(...Array<CircleBarCell>(week.runs[day]).fill("run"));
      bar.push(...Array<CircleBarCell>(week.lifts[day]).fill("lift"));
    }
  const done = bar.length;
  const planned = weeks.reduce(
    (total, week) =>
      total + Math.max(week.planned, sum(week.lifts) + sum(week.runs)),
    0
  );
  bar.push(...Array<CircleBarCell>(planned - done).fill("planned"));

  const others = people.filter(({ row }) => !row.isYou);
  const trainedToday = others.filter(({ trained }) => trained);
  const asking = others.filter(({ row }) => row.asks);
  const cheerable = others
    .filter(({ row }) => row.cheer === "offer")
    .map(({ row }) => row.uid);
  const headline =
    trainedToday.length > 1
      ? `${trainedToday.length} trained today`
      : trainedToday.length === 1
        ? `${firstName(trainedToday[0].row.name)} ${DID_TODAY[trainedToday[0].trained!].toLowerCase()}`
        : asking.length > 1
          ? `${asking.length} want a push`
          : asking.length === 1
            ? `${firstName(asking[0].row.name)} wants a push`
            : null;

  return {
    done,
    planned,
    bar,
    rows: people.map(({ row }) => row),
    todayIndex,
    cheerable,
    allCheered:
      cheerable.length === 0 && others.some(({ row }) => row.cheer === "sent"),
    headline,
  };
}

/** Whom a finish screen offers to cheer, in one line and one button:
 *  someone who asked for a push before anyone who trained today. Null with
 *  nobody left to cheer. */
export function cheerOffer(
  view: CircleWeekView
): { line: string; button: string; to: string[] } | null {
  const offered = view.rows.filter((row) => row.cheer === "offer");
  const asking = offered.filter((row) => row.asks);
  const to = asking.length > 0 ? asking : offered;
  if (to.length === 0) return null;
  const line =
    to.length > 1
      ? asking.length > 0
        ? `${to.length} of your circle want a push this week.`
        : `${to.length} of your circle trained today.`
      : asking.length > 0
        ? `${firstName(to[0].name)} wants a push this week.`
        : `${firstName(to[0].name)} ${to[0].note.toLowerCase()}.`;
  return {
    line,
    button: to.length > 1 ? "Cheer them on" : `Cheer ${firstName(to[0].name)}`,
    to: to.map((row) => row.uid),
  };
}

/** The one document a day's cheers for a member are on (`cheerOne`,
 *  functions/lib/circleWeeks.js). */
export const cheerId = (uid: string, day: string) => `cheer_${uid}_${day}`;

/** The day's cheers for `to` with the viewer's among them, as the server
 *  will have them: the phone shows its own answer without reading again. */
export function withCheers(
  events: readonly GoalSpaceEvent[],
  to: readonly string[],
  viewerUid: string,
  today: string,
  now: number
): GoalSpaceEvent[] {
  const cheered = to.map((uid): GoalSpaceEvent => {
    const id = cheerId(uid, today);
    const held = events.find((e) => e.id === id);
    return {
      id,
      uid,
      kind: "cheered",
      text: null,
      weekKey: null,
      supporterIds: [
        ...(held?.supporterIds ?? []).filter((s) => s !== viewerUid),
        viewerUid,
      ],
      createdAt: now,
    };
  });
  const ids = new Set(cheered.map((e) => e.id));
  return [...cheered, ...events.filter((e) => !ids.has(e.id))];
}

/** The day's cheers for `to` without the viewer's: the ones the server
 *  would not take. A cheer nobody is left on is gone. */
export function withoutCheers(
  events: readonly GoalSpaceEvent[],
  to: readonly string[],
  viewerUid: string,
  today: string
): GoalSpaceEvent[] {
  const ids = new Set(to.map((uid) => cheerId(uid, today)));
  return events.flatMap((e) => {
    if (!ids.has(e.id)) return [e];
    const supporterIds = e.supporterIds.filter((uid) => uid !== viewerUid);
    return supporterIds.length > 0 ? [{ ...e, supporterIds }] : [];
  });
}

/** One line of a Circle's Recent: who, what they did, and when. */
export interface CircleRecentLine {
  id: string;
  name: string;
  photoURL: string | null;
  did: string;
  at: number;
}

const EVENT_DID: Record<Exclude<GoalSpaceEvent["kind"], "cheered">, string> = {
  joined: "joined the circle",
  session_completed: "completed a session",
  routine_shared: "shared a routine",
};

/** How many lines Recent shows. */
export const RECENT_MAX = 8;

/**
 * What has happened in the Circle lately, newest first: who joined, who
 * shared a session, who cheered whom, and who asked for a push this week.
 * Cheers name only people still in the Circle and on neither side of a
 * block, as `members` already leaves them out.
 */
export function circleRecent({
  members,
  events,
  viewerUid,
  today,
}: {
  members: readonly GoalSpaceMember[];
  events: readonly GoalSpaceEvent[];
  viewerUid: string;
  today: string;
}): CircleRecentLine[] {
  const weekKey = localWeekKey(parseLocalDate(today));
  const byUid = new Map(members.map((m) => [m.uid, m]));
  const nameOf = (m: GoalSpaceMember) =>
    m.uid === viewerUid ? "You" : m.displayName;
  const lines: CircleRecentLine[] = [];
  for (const m of members)
    if (m.status?.value === "push" && m.status.weekKey === weekKey)
      lines.push({
        id: `push_${m.uid}`,
        name: nameOf(m),
        photoURL: m.photoURL,
        did:
          m.uid === viewerUid
            ? "asked for a push this week"
            : "wants a push this week",
        at: m.status.at,
      });
  for (const e of events) {
    if (e.kind !== "cheered") {
      const author = byUid.get(e.uid);
      lines.push({
        id: e.id,
        name: author ? nameOf(author) : "Someone",
        photoURL: author?.photoURL ?? null,
        did: `${EVENT_DID[e.kind]}${e.text ? `: “${e.text}”` : ""}`,
        at: e.createdAt,
      });
      continue;
    }
    const cheered = byUid.get(e.uid);
    const givers = e.supporterIds.flatMap((uid) => byUid.get(uid) ?? []);
    const last = givers.at(-1);
    if (!cheered || !last) continue;
    const others = givers.length - 1;
    lines.push({
      id: e.id,
      name:
        nameOf(last) +
        (others > 0
          ? ` and ${others === 1 ? "1 other" : `${others} others`}`
          : ""),
      photoURL: last.photoURL,
      did: `cheered ${cheered.uid === viewerUid ? "you" : firstName(cheered.displayName)} on`,
      at: e.createdAt,
    });
  }
  return lines.sort((a, b) => b.at - a.at).slice(0, RECENT_MAX);
}
