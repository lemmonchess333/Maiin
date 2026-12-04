/**
 * Phase 2 — post-completion kudos.
 *
 * The proposal's safest social pattern: AFTER the user finishes a workout/run,
 * if someone they FOLLOW also trained today, offer a one-tap, dismissible
 * "Give them props?" prompt. Social appears after achievement, never before action;
 * it's optional, rate-limited to once/day, and needs no push notification.
 *
 * This module is the pure decision layer — given the user's feed items (which
 * already carry author + activityId + createdAt), pick the kudos candidate.
 * Kept Firestore-free and `now`-injected so it's unit-testable.
 */
import { localDateString } from "@/lib/dateHelpers";

/** The fields of a feed item this decision depends on (subset of FeedItem). */
export interface KudosFeedItemLike {
  activityId?: string;
  authorId: string;
  authorName?: string;
  authorPhotoURL?: string;
  type?: "run" | "workout";
  /** Firestore Timestamp ({toDate}), Date, or epoch millis. */
  createdAt?: { toDate: () => Date } | Date | number | unknown;
}

export interface KudosCandidate {
  activityId: string;
  authorId: string;
  authorName: string;
  authorPhotoURL?: string;
  type: "run" | "workout";
  /** Honest recency label so the prompt never claims "today" for yesterday's session. */
  when?: "today" | "yesterday" | "recently";
}

const KUDOS_WINDOW_MS = 48 * 3_600_000;

/** Local YYYY-MM-DD (the user's "today", not UTC). */
export function localDayKey(d: Date): string {
  return localDateString(d);
}

function toDate(v: KudosFeedItemLike["createdAt"]): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v === "number") return new Date(v);
  if (
    typeof v === "object" &&
    typeof (v as { toDate?: unknown }).toDate === "function"
  ) {
    try {
      return (v as { toDate: () => Date }).toDate();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * From a newest-first feed, pick the most recent activity posted within the
 * last 48 hours by someone other than the current user. Returns null when
 * there's nothing recent to kudos — never fabricating social proof.
 */
export function pickKudosCandidate(
  items: KudosFeedItemLike[],
  myUid: string,
  now: Date
): KudosCandidate | null {
  const today = localDayKey(now);
  const yesterday = localDayKey(new Date(now.getTime() - 86_400_000));
  const cutoffMs = now.getTime() - KUDOS_WINDOW_MS;
  for (const it of items) {
    if (it.authorId === myUid) continue;
    if (!it.activityId || !it.authorName) continue;
    const created = toDate(it.createdAt);
    if (!created || created.getTime() < cutoffMs || created.getTime() > now.getTime() + 300_000) {
      continue;
    }
    const day = localDayKey(created);
    const when: KudosCandidate["when"] =
      day === today ? "today" : day === yesterday ? "yesterday" : "recently";
    return {
      activityId: it.activityId,
      authorId: it.authorId,
      authorName: it.authorName,
      authorPhotoURL: it.authorPhotoURL,
      type: it.type === "run" ? "run" : "workout",
      when,
    };
  }
  return null;
}
