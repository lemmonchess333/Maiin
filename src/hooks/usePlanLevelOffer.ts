import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { buildActivityLevelPersistPayload } from "@/lib/goalWeightPlan";
import type { ActivityLevel } from "@/lib/tdee";
import {
  planLevelMove,
  type PlannedTraining,
} from "@/lib/trainingActivityLevel";
import { saveActivityLevel } from "./activityLevelSave";
import { useLocalDateKey } from "./useLocalDateKey";
import { usePlannedTraining } from "./usePlannedTraining";
import { useTrainingFuelData } from "./useTrainingFuelData";

/** `users/{uid}/settings/{this}` = `{ declined }`, the level the plan asked
 *  for when "Keep" was tapped. The same ask is not made again; a plan that
 *  changes enough to ask for another level is a new one. */
export const PLAN_LEVEL_OFFER_SETTINGS_DOC = "planLevelOffer";

export interface PlanLevelOffer {
  planned: PlannedTraining;
  from: ActivityLevel;
  to: ActivityLevel;
  /** The calorie target the change saves. */
  nextTarget: number;
}

export interface UsePlanLevelOffer {
  offer: PlanLevelOffer | null;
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
 * "chosen"). The caller mounts it only where the level sets the target.
 */
export function usePlanLevelOffer(currentTarget: number): UsePlanLevelOffer {
  const { user, profile, updateProfile } = useAuth();
  const uid = user?.uid ?? null;
  const today = useLocalDateKey();
  const asks = !!profile && profile.activityLevelSource !== "chosen";
  const { program } = useTrainingFuelData(asks ? uid : null, today);
  const { planned } = usePlannedTraining(asks ? profile : null, program, today);

  const found = useMemo(() => {
    if (!asks || !profile || !planned) return null;
    const from = profile.activityLevel ?? "moderate";
    const to = planLevelMove(from, profile, planned);
    if (!to) return null;
    const next = buildActivityLevelPersistPayload(profile, to, "plan");
    // As the steps' offer: not one that would also move the goal phase, or
    // one the calorie floor swallows.
    if (!next.keepsPhase || next.targetCalories === currentTarget) return null;
    return { from, to, next, planned, before: profile };
  }, [asks, profile, planned, currentTarget]);

  /** The level "Keep" was last tapped on. Read only with something to ask. */
  const [kept, setKept] = useState<{
    uid: string;
    level: unknown;
  } | null>(null);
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
        setKept({ uid, level: data.declined ?? null });
      })
      .catch((err) => {
        // Unknown whether it was answered: say nothing.
        logger.error("[planLevelOffer] settings read failed", err);
      });
    return () => {
      alive = false;
    };
  }, [asking, uid]);

  /** The level answered on this screen, so the card goes at once. */
  const [answered, setAnswered] = useState<string | null>(null);

  const saveKeep = useCallback(
    async (forUid: string, level: ActivityLevel): Promise<boolean> => {
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", forUid, "settings", PLAN_LEVEL_OFFER_SETTINGS_DOC),
            { declined: level },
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
    const key = `${uid}:${found.to}`;
    setAnswered(key);
    if (!(await saveKeep(uid, found.to))) {
      setAnswered((current) => (current === key ? null : current));
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [found, uid, saveKeep]);

  const accept = useCallback(async () => {
    if (!found || !uid) return;
    const key = `${uid}:${found.to}`;
    setAnswered(key);
    const saved = await saveActivityLevel({
      before: found.before,
      from: found.from,
      to: found.to,
      payload: found.next.payload,
      updateProfile,
      onUndone: () => saveKeep(uid, found.to),
    });
    if (!saved) setAnswered((current) => (current === key ? null : current));
  }, [found, uid, updateProfile, saveKeep]);

  const open =
    found !== null &&
    kept?.uid === uid &&
    kept.level !== found.to &&
    answered !== `${uid}:${found.to}`;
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
    accept,
    keep,
  };
}
