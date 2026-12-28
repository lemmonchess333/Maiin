import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { useActivityWeek } from "./useActivityWeek";
import { useTargetReduction } from "./useTargetReduction";
import { buildActivityLevelPersistPayload } from "@/lib/goalWeightPlan";
import { stepActivityOffer, type StepActivityOffer } from "@/lib/stepActivity";
import { activityLevelForPlan } from "@/lib/trainingActivityLevel";
import { saveActivityLevel } from "./activityLevelSave";
import { useLocalDateKey } from "./useLocalDateKey";
import { usePlannedTraining } from "./usePlannedTraining";
import { useTrainingFuelData } from "./useTrainingFuelData";

/** `users/{uid}/settings/{this}` = `{ dismissedAt }`, the time "Keep" was
 *  tapped, in ms. On the account, so a phone that was told "keep" does not
 *  ask again from another. No step count is stored. */
export const STEP_OFFER_SETTINGS_DOC = "stepActivityOffer";

export interface UseStepActivityOffer {
  offer: StepActivityOffer | null;
  /** The calorie target the change saves; null without an offer. */
  nextTarget: number | null;
  /** Save the new level, in the same patch Settings → Nutrition's save
   *  writes, with an Undo on the toast. */
  accept: () => Promise<void>;
  /** Keep the level, and hide the offer for 30 days. */
  keep: () => Promise<void>;
}

/**
 * The activity level offer (whole-app grill Q31): last week's steps from
 * Apple Health against the stored activity level, and the save when the
 * person takes it. The rules are `stepActivity.ts`'s; this reads what they
 * need (the week's daily totals, the account's last "Keep", and the lifts
 * logged that week) and says nothing until all three are in.
 *
 * The caller mounts it only where steps can change the target
 * (`stepsFeedTheTarget`); off the phone, or with Health not connected,
 * nothing is read and there is no offer.
 */
export function useStepActivityOffer(
  currentTarget?: number
): UseStepActivityOffer {
  const { user, profile, updateProfile } = useAuth();
  const uid = user?.uid ?? null;
  const today = useLocalDateKey();
  const activity = useActivityWeek(uid, today);
  const { week, connected: reading, days } = activity;
  const fuel = useTrainingFuelData(reading ? uid : null, today);
  const { program, workouts, workoutsLoaded } = fuel;
  const plan = usePlannedTraining(reading ? profile : null, program, today);

  const [dismissal, setDismissal] = useState<{
    uid: string;
    at: number | null;
    readAt: number;
  } | null>(null);
  useEffect(() => {
    if (!reading || !uid) return;
    let alive = true;
    getDoc(doc(db, "users", uid, "settings", STEP_OFFER_SETTINGS_DOC))
      .then((snap) => {
        if (!alive) return;
        const at = snap.exists()
          ? (snap.data() as { dismissedAt?: unknown }).dismissedAt
          : undefined;
        setDismissal({
          uid,
          at: typeof at === "number" ? at : null,
          readAt: Date.now(),
        });
      })
      .catch((err) => {
        // Unknown whether "Keep" was tapped: say nothing rather than ask
        // someone who already answered.
        logger.error("[stepActivityOffer] settings read failed", err);
      });
    return () => {
      alive = false;
    };
  }, [reading, uid]);

  /** The week answered on this screen, so the card goes at once. */
  const [answered, setAnswered] = useState<string | null>(null);

  const candidate = useMemo(() => {
    if (!reading || !uid || !profile) return null;
    if (!days) return null;
    if (dismissal?.uid !== uid || !workoutsLoaded) return null;
    if (answered === `${uid}:${week.weekKey}`) return null;
    const offer = stepActivityOffer({
      storedLevel: profile.activityLevel,
      dailySteps: days,
      todayKey: today,
      liftDays: workouts.map((w) => w.date),
      dismissedAtMs: dismissal.at,
      nowMs: dismissal.readAt,
      planLevel: plan.planned
        ? activityLevelForPlan(profile, plan.planned)
        : null,
    });
    // A move down waits until the plan's own level is known: it may be the
    // running that holds the level up.
    if (offer?.direction === "down" && plan.pending) return null;
    if (!offer) return null;
    // Taken, the level is the person's own: their steps chose it, and a
    // plan that asks for less does not offer it back down.
    const next = buildActivityLevelPersistPayload(profile, offer.to, "chosen");
    const now = buildActivityLevelPersistPayload(profile, offer.from, "chosen");
    // A change that would also move the goal phase is not this offer's,
    // and one the calorie floor swallows changes nothing.
    const displayed =
      currentTarget ?? profile.targetCalories ?? now.targetCalories;
    // A stale formula could make the actual change go the opposite way.
    if (
      !next.keepsPhase ||
      (offer.direction === "down"
        ? next.targetCalories >= displayed
        : next.targetCalories <= displayed)
    )
      return null;
    return { offer, next, before: profile };
  }, [
    reading,
    uid,
    profile,
    days,
    week.weekKey,
    dismissal,
    workoutsLoaded,
    answered,
    today,
    workouts,
    plan.planned,
    plan.pending,
    currentTarget,
  ]);
  const lower =
    candidate?.offer.direction === "down"
      ? {
          profile: candidate.before,
          level: candidate.offer.to,
          target: candidate.next.targetCalories,
        }
      : null;
  const check = useTargetReduction(lower, today, plan.planned, fuel, activity);
  const found = check.allowed ? candidate : null;

  const saveKeep = useCallback(async (forUid: string): Promise<boolean> => {
    try {
      await settleWrite(
        setDocGuarded(
          doc(db, "users", forUid, "settings", STEP_OFFER_SETTINGS_DOC),
          { dismissedAt: Date.now() },
          { merge: true }
        ),
        { label: "stepActivityOffer.keep" }
      );
      return true;
    } catch (err) {
      logger.error("[stepActivityOffer] keep save failed", err);
      return false;
    }
  }, []);

  const keep = useCallback(async () => {
    if (!found || !uid) return;
    const key = `${uid}:${found.offer.weekKey}`;
    setAnswered(key);
    if (!(await saveKeep(uid))) {
      setAnswered((current) => (current === key ? null : current));
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [found, uid, saveKeep]);

  const accept = useCallback(async () => {
    if (!found || !uid) return;
    const { offer, next, before } = found;
    const key = `${uid}:${offer.weekKey}`;
    setAnswered(key);
    const saved = await saveActivityLevel({
      before,
      from: offer.from,
      payload: next.payload,
      updateProfile,
      // Undo is a "Keep": the offer stays away for its 30 days.
      onUndone: () => saveKeep(uid),
    });
    if (!saved) setAnswered((current) => (current === key ? null : current));
  }, [found, uid, updateProfile, saveKeep]);

  return {
    offer: found?.offer ?? null,
    nextTarget: found?.next.targetCalories ?? null,
    accept,
    keep,
  };
}
