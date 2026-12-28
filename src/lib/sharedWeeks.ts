import type { FeedItem } from "@/hooks/useSocialFeed";
import { createdAtMs } from "@/lib/activityFeedItem";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  startOfLocalWeek,
} from "@/lib/dateHelpers";
import { postTitle } from "@/lib/postTitle";
import { formatDayMonth, formatMonth, keepTogether } from "@/utils/formatters";

/** The weeks a profile's training is drawn over. */
export const SHARED_WEEKS = 12;

/** What a day or a session holds: a brick is both. */
export type SportKind = "run" | "lift" | "both";

export interface SharedSession {
  /** The post it was shared as: its row opens it. */
  postId: string;
  kind: SportKind;
  title: string;
  dateKey: string;
  /** Zero when the post carries none. */
  distanceM: number;
  volumeKg: number;
}

export interface SharedDay {
  dateKey: string;
  /** Null for a day with nothing shared. They may well have trained. */
  kind: SportKind | null;
  inFuture: boolean;
}

export interface SharedWeek {
  /** Its Monday. */
  key: string;
  days: SharedDay[];
  /** Newest first. */
  sessions: SharedSession[];
  distanceM: number;
  volumeKg: number;
}

/** What a post holds, by its type and the figures it carries. */
export function postKind(item: FeedItem): SportKind | null {
  const { distance, totalVolume } = item.activity ?? {};
  const run =
    item.type === "run" || (typeof distance === "number" && distance > 0);
  const lift =
    item.type === "workout" ||
    (typeof totalVolume === "number" && totalVolume > 0);
  return run ? (lift ? "both" : "run") : lift ? "lift" : null;
}

const positive = (n: unknown) => (typeof n === "number" && n > 0 ? n : 0);

/** The Monday the first of the drawn weeks starts on. */
export function sharedWeeksFrom(now: Date = new Date()): Date {
  return addLocalDays(startOfLocalWeek(now), -(SHARED_WEEKS - 1) * 7);
}

/**
 * A person's last twelve weeks, Monday first and oldest first, from the
 * posts they shared: each day's marks, each week's sessions and its three
 * figures. Shared only, because that is all a profile can read. A session
 * that carries a distance adds it and one that carries a volume adds that,
 * so a brick counts towards both.
 *
 * `items` must hold every post since `sharedWeeksFrom`: a week whose posts
 * were not read would be drawn as a week with nothing shared.
 */
export function sharedWeeks(
  items: readonly FeedItem[],
  now: Date = new Date()
): SharedWeek[] {
  const todayKey = localDateString(now);
  const first = sharedWeeksFrom(now);
  const byDay = new Map<string, SharedSession[]>();
  const newestFirst = [...items].sort(
    (a, b) => createdAtMs(b.createdAt) - createdAtMs(a.createdAt)
  );
  for (const item of newestFirst) {
    const ms = createdAtMs(item.createdAt);
    const kind = postKind(item);
    if (!Number.isFinite(ms) || ms <= 0 || !kind) continue;
    const dateKey = localDateString(new Date(ms));
    const day = byDay.get(dateKey) ?? [];
    day.push({
      postId: item.id,
      kind,
      title: postTitle(item.activity) ?? (kind === "lift" ? "Workout" : "Run"),
      dateKey,
      distanceM: positive(item.activity?.distance),
      volumeKg: positive(item.activity?.totalVolume),
    });
    byDay.set(dateKey, day);
  }
  return Array.from({ length: SHARED_WEEKS }, (_, w) => {
    const days = Array.from({ length: 7 }, (_, d): SharedDay => {
      const dateKey = localDateString(addLocalDays(first, w * 7 + d));
      const kinds = new Set((byDay.get(dateKey) ?? []).map((s) => s.kind));
      return {
        dateKey,
        kind: kinds.size === 0 ? null : kinds.size > 1 ? "both" : [...kinds][0],
        inFuture: dateKey > todayKey,
      };
    });
    const sessions = [...days]
      .reverse()
      .flatMap((day) => byDay.get(day.dateKey) ?? []);
    return {
      key: days[0].dateKey,
      days,
      sessions,
      distanceM: sessions.reduce((sum, s) => sum + s.distanceM, 0),
      volumeKg: sessions.reduce((sum, s) => sum + s.volumeKg, 0),
    };
  });
}

/** "21–27 December", and "30 Nov – 6 Dec" for a week over two months. */
export function sharedWeekLabel(mondayKey: string): string {
  const from = parseLocalDate(mondayKey);
  const to = addLocalDays(from, 6);
  return from.getMonth() === to.getMonth()
    ? keepTogether(`${from.getDate()}–${to.getDate()} ${formatMonth(to)}`)
    : `${keepTogether(formatDayMonth(from))} – ${keepTogether(formatDayMonth(to))}`;
}
