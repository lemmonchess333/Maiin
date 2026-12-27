import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth, type UserProfile } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { buildActivityLevelPersistPayload } from "@/lib/goalWeightPlan";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { useActivityWeek } from "./useActivityWeek";
import { useTargetReduction } from "./useTargetReduction";
import type { ActivityLevel } from "@/lib/tdee";
import {
  planLevelMove,
  type PlannedTraining,
} from "@/lib/trainingActivityLevel";
import { saveActivityLevel } from "./activityLevelSave";
import { useLocalDateKey } from "./useLocalDateKey";
import { usePlannedTraining } from "./usePlannedTraining";
import { useTrainingFuelData } from "./useTrainingFuelData";

/** `users/{uid}/settings/{this}` = `{ declined }`, the ask "Keep" was tapped
 *  on (`askKey`). */
export const PLAN_LEVEL_OFFER_SETTINGS_DOC = "planLevelOffer";

/** One ask: the move, and the goal the plan is for. The same ask is not made
 *  again; from another level, or for another race or running goal, it is a new
 *  one. Kept by the level alone, one "Keep" silenced it for good. */
function askKey(
  profile: UserProfile,
  from: ActivityLevel,
  to: ActivityLevel
): string {
  const goal = profile.nonRaceGoal;
  const plan =
    profile.raceGoal?.targetDate ??
    (goal ? `${goal.kind}-${goal.target}` : "none");
  return `${from}>${to}@${plan}`;
}

export interface PlanLevelOffer {
  planned: PlannedTraining;
  from: ActivityLevel;
  to: ActivityLevel;
  /** The calorie target the change saves. */
  nextTarget: number;
}

export interface UsePlanLevelOffer {
  offer: PlanLevelOffer | null;
  /** Whether there is an ask is not known yet: the plan's week is still
   *  being worked out, or the last answer read. */
  reading: boolean;
  accept: () => Promise<void>;
  keep: () => Promise<void>;
}

/**
 * The plan's offer to move the activity level (G1): a new race, more run
 * days or fewer lifts can leave the daily target counting training the
 * plan no longer holds, or missing some it does. The target never moves by
 * itself, so this asks.
 *
 * Nothing is asked of a level the person picked (`activityLevelSource`
 * "chosen"), nor for a race so near that the plan is its last weeks alone:
 * they are over before a level set for them would suit. The caller mounts it only where the level sets the target.
 */
export function usePlanLevelOffer(currentTarget: number): UsePlanLevelOffer {
  const { user, profile, updateProfile } = useAuth();
  const uid = user?.uid ?? null;
  const today = useLocalDateKey();
  const asks = !!profile && profile.activityLevelSource !== "chosen";
  const fuel = useTrainingFuelData(asks ? uid : null, today);
  const { planned, pending } = usePlannedTraining(
    asks ? profile : null,
    fuel.program,
    today
  );

  const candidate = useMemo(() => {
    if (!asks || !profile || !planned || planned.lastWeeksOnly) return null;
    const from = profile.activityLevel ?? "moderate";
    const to = planLevelMove(from, profile, planned);
    if (!to) return null;
    const next = buildActivityLevelPersistPayload(profile, to, "plan");
    // As the steps' offer: not one that would also move the goal phase, or
    // one the calorie floor swallows.
    if (!next.keepsPhase || next.targetCalories === currentTarget) return null;
    // Nor a lower target to someone losing weight, whose day is short by
    // choice already: how fast they lose says whether the level is right,
    // and less food on top is never the app's idea.
    if (
      next.targetCalories < currentTarget &&
      getNutritionPhase(profile) !== "recomp"
    )
      return null;
    return {
      from,
      to,
      ask: askKey(profile, from, to),
      next,
      planned,
      before: profile,
    };
  }, [asks, profile, planned, currentTarget]);

  const lower =
    candidate && candidate.next.targetCalories < currentTarget
      ? {
          profile: candidate.before,
          level: candidate.to,
          target: candidate.next.targetCalories,
        }
      : null;
  const activity = useActivityWeek(lower ? uid : null, today);
  const check = useTargetReduction(lower, today, planned, fuel, activity);
  const found = check.allowed ? candidate : null;

  /** The ask "Keep" was last tapped on. Read only with something to ask. */
  const [kept, setKept] = useState<{
    uid: string;
    ask: unknown;
  } | null>(null);
  /** The account whose last answer could not be read. */
  const [unreadFor, setUnreadFor] = useState<string | null>(null);
  const asking = found !== null;
  useEffect(() => {
    if (!asking || !uid) return;
    let alive = true;
    getDoc(doc(db, "users", uid, "settings", PLAN_LEVEL_OFFER_SETTINGS_DOC))
      .then((snap) => {
        if (!alive) return;
        const data = snap.exists()
          ? (snap.data() as { declined?: unknown })
          : {};
        setKept({ uid, ask: data.declined ?? null });
      })
      .catch((err) => {
        // Unknown whether it was answered: say nothing.
        logger.error("[planLevelOffer] settings read failed", err);
        if (alive) setUnreadFor(uid);
      });
    return () => {
      alive = false;
    };
  }, [asking, uid]);

  /** The ask answered on this screen, so the card goes at once. */
  const [answered, setAnswered] = useState<string | null>(null);

  const saveKeep = useCallback(
    async (forUid: string, ask: string): Promise<boolean> => {
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", forUid, "settings", PLAN_LEVEL_OFFER_SETTINGS_DOC),
            { declined: ask },
            { merge: true }
          ),
          { label: "planLevelOffer.keep" }
        );
        return true;
      } catch (err) {
        logger.error("[planLevelOffer] keep save failed", err);
        return false;
      }
    },
    []
  );

  const keep = useCallback(async () => {
    if (!found || !uid) return;
    const key = `${uid}:${found.ask}`;
    setAnswered(key);
    if (!(await saveKeep(uid, found.ask))) {
      setAnswered((current) => (current === key ? null : current));
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [found, uid, saveKeep]);

  const accept = useCallback(async () => {
    if (!found || !uid) return;
    const key = `${uid}:${found.ask}`;
    setAnswered(key);
    const saved = await saveActivityLevel({
      before: found.before,
      from: found.from,
      payload: found.next.payload,
      updateProfile,
      onUndone: () => saveKeep(uid, found.ask),
    });
    if (!saved) setAnswered((current) => (current === key ? null : current));
  }, [found, uid, updateProfile, saveKeep]);

  const open =
    found !== null &&
    kept?.uid === uid &&
    kept.ask !== found.ask &&
    answered !== `${uid}:${found.ask}`;
  return {
    offer:
      open && found
        ? {
            planned: found.planned,
            from: found.from,
            to: found.to,
            nextTarget: found.next.targetCalories,
          }
        : null,
    reading:
      pending ||
      check.pending ||
      (asking && kept?.uid !== uid && unreadFor !== uid),
    accept,
    keep,
  };
}
