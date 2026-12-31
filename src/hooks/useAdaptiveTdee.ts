import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { parseLocalDate } from "@/lib/dateHelpers";
import { useLocalDateKey } from "./useLocalDateKey";
import { useAdaptiveEvidence } from "./useAdaptiveEvidence";
import {
  resolveAdaptiveTarget,
  isPersonalTargetWorkedOut,
  type AdaptiveTdeeView,
} from "@/lib/adaptiveTarget";
import { isAdaptiveExcludedDate, isAdaptiveFrozen } from "@/lib/taperNutrition";
import { learnedGoalOffset } from "@/lib/goalWeightPlan";
import { knownRestingBurn } from "@/lib/foodAfterTraining";
import { appendProChange } from "@/lib/proReport";

/**
 * Nutr2 / #981 + #982 — the client-side adaptive-TDEE plumbing.
 *
 * This hook is deliberately thin: it loads the trailing-window data, holds the
 * session display state (the high-water warmup latch), and persists cap state.
 * ALL of the decision logic — estimate → weekly cap → source precedence →
 * view assembly — lives in the pure `resolveAdaptiveTarget` engine
 * (`src/lib/adaptiveTarget.ts`), which is where the behaviour is table-tested.
 *
 * Applied ONLY for Pro/trial users without a manual calorie override (Q4 lock
 * A). Since the whole-app grill's Q49 and Q87 the estimate is worked out for
 * a free account too (the same reads, shared with Home and Food through
 * `useAdaptiveEvidence`), so it can be told its personal target; its view is
 * `active: false` with the formula as `value`. A manual override, or no
 * account, reads nothing. `useEffectiveTargets` consumes this and is the
 * single source of truth that surfaces it everywhere.
 */
export type { AdaptiveTdeeView } from "@/lib/adaptiveTarget";

export function useAdaptiveTdee(): AdaptiveTdeeView {
  const { user, profile, updateProfile } = useAuth();
  const { isPro } = useSubscription(); // isPro is true during trial too

  // Formula target = the stored base (customCalorieTarget wins over a stale
  // targetCalories copy when both exist on the profile).
  const formulaTarget =
    profile?.customCalorieTarget || profile?.targetCalories || 2200;
  // Offset baked into formulaTarget, re-applied to the learned maintenance
  // estimate so the adaptive target preserves the deficit/surplus.
  const goalOffset = learnedGoalOffset(profile);
  const restingBurn = profile ? knownRestingBurn(profile) : null;
  const isManualOverride = !!profile?.customCalorieTarget;
  const workedOut = isPersonalTargetWorkedOut({
    hasUser: !!user,
    isManualOverride,
  });
  const capPrev = profile?.adaptiveCapState ?? null;

  const today = useLocalDateKey();
  const { intakeByDay, weighIns, loaded } = useAdaptiveEvidence(
    workedOut ? (user?.uid ?? null) : null,
    today
  );
  const now = useMemo(() => parseLocalDate(today), [today]);
  const [latched, setLatched] = useState(0);
  const persistKeyRef = useRef("");

  const resolved = useMemo(() => {
    const excluded = (k: string) => isAdaptiveExcludedDate(k, profile);
    const intakeFiltered = intakeByDay.filter((i) => !excluded(i.dateKey));
    const weighInsFiltered = weighIns.filter((w) => !excluded(w.dateKey));
    return resolveAdaptiveTarget({
      hasUser: !!user,
      isPro,
      isManualOverride,
      formulaTarget,
      goalOffset,
      restingBurn,
      intakeByDay: intakeFiltered,
      weighIns: weighInsFiltered,
      loaded,
      capPrev,
      now,
      latched,
      frozen: isAdaptiveFrozen(now, profile),
    });
  }, [
    user,
    profile,
    isPro,
    isManualOverride,
    formulaTarget,
    goalOffset,
    restingBurn,
    intakeByDay,
    weighIns,
    loaded,
    capPrev,
    now,
    latched,
  ]);

  // Persist the new cap state once (guarded so the resulting profile reload
  // doesn't re-trigger the write).
  useEffect(() => {
    if (!resolved.capChanged) return;
    const capState = resolved.capState;
    if (!capState) {
      if (persistKeyRef.current === "dropped") return;
      persistKeyRef.current = "dropped";
      const retry = () => {
        persistKeyRef.current = "";
      };
      void updateProfile({ adaptiveCapState: null })
        .then((result) => (result.ok ? undefined : retry()))
        .catch(retry);
      return;
    }
    const key = `${capState.lastApplied}@${capState.lastAppliedAt}`;
    if (persistKeyRef.current === key) return;
    persistKeyRef.current = key;
    // The move, for what Pro did (App1 Q56). A target only moves when it is
    // applied, which is Pro's; from the formula on the first engage, as
    // `applyWeeklyCap` seeds it.
    const change = {
      kind: "calories" as const,
      at: capState.lastAppliedAt,
      from: Math.round(capPrev?.lastApplied ?? formulaTarget),
      to: capState.lastApplied,
    };
    const changes = profile?.proChanges;
    void updateProfile({ adaptiveCapState: capState })
      .then((result) => {
        if (!result.ok) {
          if (persistKeyRef.current === key) persistKeyRef.current = "";
          return;
        }
        // Its own write, after the target's: a record that failed to save
        // must never cost the target its own.
        void updateProfile({
          proChanges: appendProChange(changes, change),
        }).catch(() => {});
      })
      .catch(() => {
        if (persistKeyRef.current === key) persistKeyRef.current = "";
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per new cap state; the change's other inputs are read at that moment
  }, [resolved, updateProfile]);

  // Raise the high-water latch (legitimate derived-state-from-prop case).
  // warmupFraction === max(latched, liveFraction), so it is the new high-water.
  useEffect(() => {
    const { warmupFraction } = resolved.view;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (warmupFraction > latched) setLatched(warmupFraction);
  }, [resolved.view, latched]);

  return resolved.view;
}
