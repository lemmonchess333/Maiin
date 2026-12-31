import { useCallback, useEffect, useMemo, useState } from "react";
import type { ProgramState } from "@/features/program/programTypes";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type { SessionsInFlight } from "@/hooks/useSessionsInFlight";
import { useProfileSelector, type UserProfile } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { subscribeProgramState } from "@/lib/programStateStore";
import type { SessionInProgress } from "@/lib/sessionsInFlight";

type Rule = typeof import("@/lib/workoutToResume");
let loaded: Rule | null = null;

/** The rule, loaded the first time a workout waits, and asked for again on
 *  reconnecting if it could not come. */
function useRule(wanted: boolean): Rule | null {
  const [rule, setRule] = useState(loaded);
  useEffect(() => {
    if (!wanted || rule) return;
    let live = true;
    const load = () => {
      import("@/lib/workoutToResume").then(
        (module) => {
          loaded = module;
          if (live) setRule(module);
        },
        (error) => logger.warn("[useWorkoutToResume] rule not loaded", error)
      );
    };
    load();
    window.addEventListener("online", load);
    return () => {
      live = false;
      window.removeEventListener("online", load);
    };
  }, [wanted, rule]);
  return rule;
}

/** The plan document as last read, null with none, undefined until it has
 *  answered. It joins the listener the app holds for the whole signed-in
 *  session (`programStateStore`), so it reads nothing of its own. */
function useStoredPlan(uid: string | null): ProgramState | null | undefined {
  const [read, setRead] = useState<{
    uid: string;
    plan: ProgramState | null;
  } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeProgramState(
      uid,
      ({ data, exists, fromCache }) => {
        // As Home: this phone holding no plan yet is not the account having
        // none.
        if (!exists && fromCache) return;
        setRead({ uid, plan: data });
      },
      // A plan already read stays the one there is.
      () => setRead((last) => (last?.uid === uid ? last : { uid, plan: null }))
    );
  }, [uid]);
  return read && read.uid === uid ? read.plan : undefined;
}

/**
 * The kept workout the bar over the tabs offers back, or null: the answer
 * Home and Train give (`workoutToResume`).
 *
 * Until the plan has answered, nothing is said of a programme day's
 * workout, as Home says nothing of it: neither offered, to be taken back a
 * moment later, nor passed over for an older one. It is asked on every
 * page, the ones without the bar included, so leaving Home finds the answer
 * ready, and one already read is kept through a read that fails.
 */
export function useWorkoutToResume(
  uid: string | null,
  { drafts, routines }: Pick<SessionsInFlight, "drafts" | "routines">
): SessionInProgress | null {
  const waiting = uid !== null && drafts.length > 0;
  const rule = useRule(waiting);
  const plan = useStoredPlan(waiting ? uid : null);
  const profile = useProfileSelector(
    useCallback((own: UserProfile | null) => (waiting ? own : null), [waiting])
  );
  const today = useLocalDateKey();
  return useMemo(
    () =>
      rule && profile
        ? rule.workoutToResume({ drafts, routines, plan, profile, today })
        : null,
    [rule, drafts, routines, plan, profile, today]
  );
}
