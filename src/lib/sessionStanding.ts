import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { formatClock } from "@/utils/formatters";

/** A session of today's under way: what is next to do of it. */
export type Standing = "going" | "ready to finish" | "not saved";

export function standing(session: SessionInProgress): Standing {
  if (session.reviewPending) return "not saved";
  const { sets, totalSets } = session;
  return typeof totalSets === "number" && totalSets > 0 && sets! >= totalSets
    ? "ready to finish"
    : "going";
}

/** The hero's first line while its session is under way, in place of the
 *  day's facts: they are what to know before starting. */
export function inProgressMeta(session: SessionInProgress): string[] {
  // The hero has said "Run" before a run's.
  if (session.sport === "run")
    return [session.reviewPending ? "not saved yet" : "in progress"];
  return [standing(session) === "going" ? "In progress" : "Every set done"];
}

/** A session under way in a few words, for the strip and Home's second
 *  card: where it stands, what was done of it, and its button. */
export function standingWords(session: SessionInProgress): {
  state: string;
  facts: string[];
  action: string;
} {
  const { sport, sets, totalSets, elapsedSeconds } = session;
  const counted = typeof totalSets === "number" && totalSets > 0;
  const done =
    counted && typeof sets === "number"
      ? `${sets}/${totalSets} sets`
      : sets
        ? `${sets} ${sets === 1 ? "set" : "sets"}`
        : null;
  const at = standing(session);
  return {
    state:
      at === "not saved"
        ? "Ready to review"
        : at === "ready to finish"
          ? "Ready to finish"
          : "In progress",
    facts: [...(done ? [done] : []), formatClock(elapsedSeconds)],
    action:
      at === "not saved"
        ? sport === "run"
          ? "Review run"
          : "Resume"
        : at === "ready to finish"
          ? "Finish"
          : "Resume",
  };
}
