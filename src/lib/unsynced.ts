import type { ActivityPost } from "@/lib/activityPost";
import { foodArtKindFor } from "@/lib/foodArt";
import type { FoodArtKind } from "@/lib/foodArt.data";
import {
  localDateString,
  parseLocalDate,
  addLocalDays,
} from "@/lib/dateHelpers";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import type { QueuedChange } from "@/lib/offlineQueue";
import type { PhoneHolds } from "@/lib/phoneHolds";
import { distanceValue, runTitle } from "@/lib/runLabels";
import { formatBodyWeight, type BodyWeightUnit } from "@/lib/weightUnits";
import { workoutTitle } from "@/lib/workoutLabels";
import {
  formatShortWeekdayDayMonth,
  formatTimeOfDay,
  joinFacts,
} from "@/utils/formatters";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/** Why a change is still on the phone: it has not gone yet, it was tried and
 *  did not land, or the server will never take it. */
export type UnsyncedState = "waiting" | "failed" | "refused";

/** One thing the person did that their account does not have yet, by the
 *  name they know it by. */
export interface UnsyncedChange {
  /** The document it is for, or the plan, the water or the post. */
  key: string;
  kind:
    "run" | "workout" | "meal" | "weight" | "water" | "post" | "plan" | "other";
  title: string;
  detail: string;
  state: UnsyncedState;
  /** A meal's own drawing. */
  art?: FoodArtKind;
  /** How many changes it stands for: one, except the plan's and the
   *  drinks'. */
  count: number;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const number = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

function timeOf(v: unknown): Date | null {
  const stamp = v as { toDate?: () => Date } | null | undefined;
  return typeof stamp?.toDate === "function" ? stamp.toDate() : null;
}

/** "Today", "Yesterday", "Thu 24 Dec". */
function dayWords(day: string, now: Date): string {
  return day === localDateString(now)
    ? "Today"
    : day === localDateString(addLocalDays(now, -1))
      ? "Yesterday"
      : formatShortWeekdayDayMonth(parseLocalDate(day));
}

/** "Today 18:32", "Yesterday 13:05", "Thu 24 Dec 07:02". */
const when = (at: Date, now: Date) =>
  `${dayWords(localDateString(at), now)} ${formatTimeOfDay(at)}`;

type Named = Pick<UnsyncedChange, "kind" | "title" | "detail" | "art">;

/** What the changes queued for one document come to. `whole` is false when
 *  only an edit is queued: the thing itself is saved already, and the phone
 *  is not asked what it was. */
function nameChange(
  collection: string,
  data: Record<string, unknown>,
  whole: boolean,
  queuedAt: Date,
  unit: DistanceUnit,
  now: Date
): Named {
  const at = (...stamps: unknown[]) =>
    when(stamps.map(timeOf).find((d) => d !== null) ?? queuedAt, now);
  const deleted = data.deletedAt != null;
  if (collection === "runs") {
    if (!whole)
      return {
        kind: "run",
        title: text(data.name)
          ? `Run renamed ${text(data.name)}`
          : "A change to a run",
        detail: at(),
      };
    const metres = number(data.distance);
    return {
      kind: "run",
      title: [
        text(data.name) || runTitle(data),
        metres > 0 &&
          `${distanceValue(metres, unit, 1)} ${distanceUnitLabel(unit)}`,
      ]
        .filter(Boolean)
        .join(", "),
      detail: at(data.startedAt, data.completedAt),
    };
  }
  if (collection === "workouts")
    return {
      kind: "workout",
      title: whole
        ? workoutTitle({ notes: text(data.notes) || undefined })
        : "A change to a workout",
      detail: at(data.completedAt, data.createdAt),
    };
  if (collection === "meals") {
    const name = text(data.foodName);
    const kcal = number(data.totalCalories);
    return {
      kind: "meal",
      title:
        name ||
        (deleted
          ? "A deleted meal"
          : data.deletedAt === null
            ? "A restored meal"
            : "A change to a meal"),
      detail: joinFacts([
        at(data.createdAt),
        deleted && name
          ? "deleted"
          : kcal > 0 && `${formatCalories(kcal)} ${CALORIE_UNIT}`,
      ]),
      art: name ? foodArtKindFor([name]) : undefined,
    };
  }
  return { kind: "other", title: "A change in Settings", detail: at() };
}

const WORST: Record<UnsyncedState, number> = {
  waiting: 0,
  failed: 1,
  refused: 2,
};

/** A row, and when what it names was made. */
type Dated = { queuedAt: number; row: UnsyncedChange };

function savedRows(
  queued: readonly QueuedChange[],
  unit: DistanceUnit,
  now: Date
): Dated[] {
  const byTarget = new Map<string, QueuedChange[]>();
  for (const change of queued) {
    const same = byTarget.get(change.target);
    if (same) same.push(change);
    else byTarget.set(change.target, [change]);
  }
  return [...byTarget].map(([key, changes]) => {
    const state = changes
      .map((c): UnsyncedState =>
        c.refused ? "refused" : c.failed ? "failed" : "waiting"
      )
      .reduce((a, b) => (WORST[b] > WORST[a] ? b : a));
    const queuedAt = changes[0].queuedAt;
    return {
      queuedAt,
      row: {
        key,
        state,
        count: 1,
        ...nameChange(
          changes[0].collectionPath.split("/").at(-1) ?? "",
          Object.assign({}, ...changes.map((c) => c.data)),
          changes.some((c) => !c.merge),
          new Date(queuedAt),
          unit,
          now
        ),
      } satisfies UnsyncedChange,
    };
  });
}

/** Several changes on one line that counts them, dated by the last. */
function countedRow(
  key: "plan" | "water",
  title: string,
  changes: readonly { queuedAt: number }[],
  state: UnsyncedState,
  now: Date
): Dated[] {
  if (changes.length === 0) return [];
  const queuedAt = Math.max(...changes.map((c) => c.queuedAt));
  const detail = when(new Date(queuedAt), now);
  const count = changes.length;
  return [{ queuedAt, row: { key, kind: key, title, detail, state, count } }];
}

const changesTo = (what: string, n: number) =>
  n === 1 ? `A change to ${what}` : `${n} changes to ${what}`;

/** Drinks by their number, or changes where one was taken back or put back. */
function waterTitle(drinks: PhoneHolds["drinks"]): string {
  const poured = drinks.every((d) => d.delta > 0 && !d.undoOf && !d.restore);
  if (!poured) return changesTo("your water", drinks.length);
  return drinks.length === 1 ? "A drink" : `${drinks.length} drinks`;
}

/** One line a day: a day has one weight, however often it was corrected. */
function weighInRows(
  { weighIns, weighInsFailed }: PhoneHolds,
  unit: BodyWeightUnit,
  now: Date
): Dated[] {
  const lastOf = new Map(weighIns.map((w) => [w.date, w]));
  return [...lastOf].map(([date, last]) => ({
    // Kept by day, with no time: today's are as new as anything here.
    queuedAt: addLocalDays(parseLocalDate(date), 1).getTime(),
    row: {
      key: `weight/${date}`,
      kind: "weight",
      title: last.undoOf
        ? "A change to a weigh-in"
        : `Weigh-in, ${formatBodyWeight(last.kg, unit)}`,
      detail: dayWords(date, now),
      state: weighInsFailed ? "failed" : "waiting",
      count: 1,
    },
  }));
}

function postRow(post: PhoneHolds["posts"][number], now: Date): Dated {
  const { type, activityTitle, runName, workoutName } =
    post.payload as Partial<ActivityPost>;
  const name = text(activityTitle) || text(runName) || text(workoutName);
  return {
    queuedAt: post.queuedAt,
    row: {
      key: post.key,
      kind: "post",
      title: name
        ? `Post, ${name}`
        : `Post about a ${type === "run" ? "run" : "workout"}`,
      detail: when(new Date(post.queuedAt), now),
      state: post.trouble ?? "waiting",
      count: 1,
    },
  };
}

/**
 * Everything this account has done on this phone that has not reached it,
 * newest first: one line a run, a workout, a meal, a post or a day's weight,
 * however many changes to it are queued, and one each for the plan and the
 * water. All of it from what the phone already holds.
 */
export function unsyncedChanges(
  holds: PhoneHolds,
  units: { distance: DistanceUnit; weight: BodyWeightUnit },
  now: Date = new Date()
): UnsyncedChange[] {
  return [
    ...savedRows(holds.saves, units.distance, now),
    ...countedRow(
      "plan",
      changesTo("your plan", holds.plan.length),
      holds.plan,
      "waiting",
      now
    ),
    ...countedRow(
      "water",
      waterTitle(holds.drinks),
      holds.drinks,
      holds.drinksFailed ? "failed" : "waiting",
      now
    ),
    ...weighInRows(holds, units.weight, now),
    ...holds.posts.map((post) => postRow(post, now)),
  ]
    .sort((a, b) => b.queuedAt - a.queuedAt)
    .map((r) => r.row);
}
