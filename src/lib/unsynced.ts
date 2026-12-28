import type { QueuedChange } from "@/lib/offlineQueue";
import { foodArtKindFor } from "@/lib/foodArt";
import type { FoodArtKind } from "@/lib/foodArt.data";
import {
  localDateString,
  parseLocalDate,
  addLocalDays,
} from "@/lib/dateHelpers";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { distanceValue, runTitle } from "@/lib/runLabels";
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
  /** The document it is for, or the plan. */
  key: string;
  kind: "run" | "workout" | "meal" | "plan" | "other";
  title: string;
  detail: string;
  state: UnsyncedState;
  /** A meal's own drawing. */
  art?: FoodArtKind;
  /** How many changes it stands for: one, except the plan's. */
  count: number;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const number = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

function timeOf(v: unknown): Date | null {
  const stamp = v as { toDate?: () => Date } | null | undefined;
  return typeof stamp?.toDate === "function" ? stamp.toDate() : null;
}

/** "Today 18:32", "Yesterday 13:05", "Thu 24 Dec 07:02". */
function when(at: Date, now: Date): string {
  const day = localDateString(at);
  const words =
    day === localDateString(now)
      ? "Today"
      : day === localDateString(addLocalDays(now, -1))
        ? "Yesterday"
        : formatShortWeekdayDayMonth(parseLocalDate(day));
  return `${words} ${formatTimeOfDay(at)}`;
}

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

/**
 * Everything this account has done on this phone that has not reached it,
 * newest first: one line a run, a workout or a meal, however many changes to
 * it are queued, and one for the plan. All of it from what the phone already
 * holds.
 */
export function unsyncedChanges(
  queued: readonly QueuedChange[],
  planChanges: readonly { queuedAt: number }[],
  unit: DistanceUnit,
  now: Date = new Date()
): UnsyncedChange[] {
  const byTarget = new Map<string, QueuedChange[]>();
  for (const change of queued) {
    const same = byTarget.get(change.target);
    if (same) same.push(change);
    else byTarget.set(change.target, [change]);
  }
  const rows = [...byTarget].map(([key, changes]) => {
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
  if (planChanges.length > 0) {
    const queuedAt = Math.max(...planChanges.map((c) => c.queuedAt));
    const n = planChanges.length;
    rows.push({
      queuedAt,
      row: {
        key: "plan",
        kind: "plan",
        title: n === 1 ? "A change to your plan" : `${n} changes to your plan`,
        detail: when(new Date(queuedAt), now),
        state: "waiting",
        count: n,
      },
    });
  }
  return rows.sort((a, b) => b.queuedAt - a.queuedAt).map((r) => r.row);
}
