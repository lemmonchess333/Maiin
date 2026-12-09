/**
 * Whether the user's daily calorie target is engine-ADAPTED, a MANUAL override,
 * or the plain FORMULA estimate (D6 — surface engine-adapted vs user-set).
 *
 * Pure + deterministic (`now` injected). Reads only fields that already exist on
 * the profile — no engine re-run. The "adapting" detection mirrors the adaptive-
 * TDEE engine's own marker: a real (non-epoch) `adaptiveCapState.lastAppliedAt`
 * means the learned target has been applied at least once. A manual
 * `customCalorieTarget` always wins (the user pinned it).
 *
 * Only Pro (or a trial) has a learned target APPLIED (Nutr2 Q4), so a Free
 * account reads as formula whatever cap state it carries. A trial that
 * cleared the gate leaves a real `lastAppliedAt` behind, and without this a
 * Free account read "Updated 40d ago … today's target is X" under the
 * formula figure Home and Food show it, and lost the target-drift notice,
 * which this status suppresses while "adapting". Nutr2's STATUS on held values
 * says such an account never sees the held value. `isPro` is required so a
 * new caller has to say.
 */
import { CALORIE_UNIT } from "@/utils/formatNutrition";
const EPOCH = "1970-01-01T00:00:00.000Z";

export type AdaptiveCalorieStatus =
  | { kind: "adapting"; retunedDaysAgo: number }
  | { kind: "manual" }
  | { kind: "formula" };

interface AdaptiveStatusProfile {
  customCalorieTarget?: number | null;
  adaptiveCapState?: { lastAppliedAt?: string | null } | null;
}

export function adaptiveCalorieStatus(
  profile: AdaptiveStatusProfile | null | undefined,
  /** Pro or in a trial, as `useSubscription` says. */
  isPro: boolean,
  now: number = Date.now()
): AdaptiveCalorieStatus {
  if (profile?.customCalorieTarget) return { kind: "manual" };
  if (!isPro) return { kind: "formula" };
  const at = profile?.adaptiveCapState?.lastAppliedAt;
  if (typeof at === "string" && at !== EPOCH) {
    const parsed = Date.parse(at);
    if (Number.isFinite(parsed)) {
      const retunedDaysAgo = Math.max(
        0,
        Math.floor((now - parsed) / 86_400_000)
      );
      return { kind: "adapting", retunedDaysAgo };
    }
  }
  return { kind: "formula" };
}

/**
 * One-line human label for the status.
 *
 * `appliedTarget` is the LEARNED value (`adaptiveCapState.lastApplied`) — the
 * number Home and Food actually show. Pass it wherever the label sits beneath
 * a FORMULA figure, which is the case on Settings → Nutrition: that screen is
 * the plan editor, so the calories and the macro split beside them are both
 * the pre-adaptive baseline, deliberately.
 *
 * Without it the "adapting" copy read "Adapting — retuned 3d ago from your
 * real intake + weight" directly under 2500 while every other surface showed
 * 2919. The line asserted the number above it was the adapted one; it never
 * was. Naming both is the honest fix and leaves the editor's own figures
 * internally consistent — swapping the headline to the learned value would
 * strand the macro row, which is split at the baseline.
 *
 * Omitted (or non-finite), the copy stays as it was, so callers that already
 * render the learned number are unaffected.
 */
export function adaptiveCalorieStatusLabel(
  s: AdaptiveCalorieStatus,
  appliedTarget?: number | null,
  /** A free account's formula line says what it gets: Food tells it its
   *  personal target, which Pro applies (whole-app grill Q49, Q87). The
   *  old line promised a free account a target that adapts, which never
   *  happened for it. Omitted, the Pro wording stands. */
  isPro: boolean = true
): string {
  switch (s.kind) {
    case "manual":
      return "Manual target. Tropos won’t adjust it while you set it.";
    case "adapting": {
      const when =
        s.retunedDaysAgo === 0 ? "today" : `${s.retunedDaysAgo}d ago`;
      const base = `Updated ${when} from your meals and weigh-ins.`;
      return typeof appliedTarget === "number" && Number.isFinite(appliedTarget)
        ? `${base} This is your baseline; today’s target is ${Math.round(
            appliedTarget
          ).toLocaleString()} ${CALORIE_UNIT}.`
        : base;
    }
    case "formula":
      return isPro
        ? "Formula estimate: adapts to your real expenditure once you track for a while."
        : "Formula estimate. After about two weeks of meals and weigh-ins, Food shows your personal target, and Pro uses it.";
  }
}
