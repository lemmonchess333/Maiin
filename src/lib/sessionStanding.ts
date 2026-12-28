import type { SessionInProgress } from "@/lib/sessionsInFlight";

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
