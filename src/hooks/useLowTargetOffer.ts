import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { lowTargetOffer, type LowTargetOffer } from "@/lib/lowTarget";
import { cutRateKg, lossPerWeek } from "@/lib/raceBuildCut";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import { goalFieldsBefore } from "./activityLevelSave";
import type { EffectiveTargets } from "./useEffectiveTargets";
import { useLocalDateKey } from "./useLocalDateKey";
import { usePlannedTraining } from "./usePlannedTraining";
import { loggedTrainingWeek } from "@/lib/targetEvidence";
import { useTrainingFuelData } from "./useTrainingFuelData";

/** `users/{uid}/settings/{this}` = `{ kept }`, the kg a week "Keep this
 *  pace" was tapped on. */
export const LOW_TARGET_SETTINGS_DOC = "lowTarget";

/**
 * The pace "Keep this pace" was last tapped on, 0 for none, or null while it
 * is not known. `reading` is false once it could not be read. Read only with
 * something to say.
 */
export function useLowTargetKept(uid: string | null, asking: boolean) {
  const [stored, setStored] = useState<{ uid: string; kept: number } | null>(
    null
  );
  /** The account whose answer could not be read. */
  const [unreadFor, setUnreadFor] = useState<string | null>(null);
  useEffect(() => {
    if (!asking || !uid) return;
    let alive = true;
    getDoc(doc(db, "users", uid, "settings", LOW_TARGET_SETTINGS_DOC))
      .then((snap) => {
        if (!alive) return;
        const kept = snap.exists()
          ? (snap.data() as { kept?: unknown }).kept
          : undefined;
        setStored({ uid, kept: typeof kept === "number" ? kept : 0 });
      })
      .catch((err) => {
        // Unknown whether it was answered: say nothing.
        logger.error("[lowTarget] settings read failed", err);
        if (alive) setUnreadFor(uid);
      });
    return () => {
      alive = false;
    };
  }, [asking, uid]);
  const setKept = useCallback(
    (forUid: string, kept: number | null) =>
      setStored(kept === null ? null : { uid: forUid, kept }),
    []
  );
  const kept = stored && stored.uid === uid ? stored.kept : null;
  return {
    kept,
    reading: asking && kept === null && unreadFor !== uid,
    setKept,
  };
}

export interface UseLowTargetOffer {
  offer: LowTargetOffer | null;
  /** Whether there is something to say is not known yet: the plan is still
   *  being read, or the last answer. */
  reading: boolean;
  accept: () => Promise<void>;
  keep: () => Promise<void>;
}

/**
 * Food's line for a target that leaves less than the person uses at rest,
 * and the slower pace it offers (`lowTarget.ts` holds the rules). Not in a race
 * taper, whose target is its own for those days. The target never moves by
 * itself.
 */
export function useLowTargetOffer(
  targets: Pick<
    EffectiveTargets,
    "everydayTarget" | "adaptiveSource" | "taperActive"
  >
): UseLowTargetOffer {
  const { user, profile, updateProfile } = useAuth();
  const uid = user?.uid ?? null;
  const target = targets.everydayTarget;
  const learned = targets.adaptiveSource === "learned";
  const today = useLocalDateKey();
  // Only someone losing weight can be asked, so nobody else's plan is read.
  const asks = !!profile && !targets.taperActive && cutRateKg(profile) !== null;
  const { program, sessions } = useTrainingFuelData(asks ? uid : null, today);
  // Nothing is said until the plan is read: it can change the words and the
  // pace offered.
  const { planned, pending } = usePlannedTraining(
    asks ? profile : null,
    program,
    today
  );
  const found = useMemo(
    () =>
      asks && !pending && profile
        ? lowTargetOffer({
            profile,
            target,
            learned,
            planned,
            logged: loggedTrainingWeek(sessions, today),
          })
        : null,
    [asks, pending, profile, target, learned, planned, sessions, today]
  );

  const { kept, reading, setKept } = useLowTargetKept(uid, found !== null);

  const save = useCallback(async (forUid: string, kept: number) => {
    try {
      await settleWrite(
        setDocGuarded(
          doc(db, "users", forUid, "settings", LOW_TARGET_SETTINGS_DOC),
          { kept },
          { merge: true }
        ),
        { label: "lowTarget.keep" }
      );
      return true;
    } catch (err) {
      logger.error("[lowTarget] keep save failed", err);
      return false;
    }
  }, []);

  const keep = useCallback(async () => {
    if (!found || !uid) return;
    const before = kept;
    // At once, so the line goes with the tap.
    setKept(uid, found.from);
    if (!(await save(uid, found.from))) {
      setKept(uid, before);
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [found, uid, kept, setKept, save]);

  const [taking, setTaking] = useState(false);
  const accept = useCallback(async () => {
    if (!found || !uid || !profile) return;
    setTaking(true);
    const saved = await updateProfile(found.payload);
    setTaking(false);
    if (!saved.ok) return;
    const unit = resolveBodyWeightUnit(profile.preferredWeightUnit);
    const undo = async () => {
      const back = await updateProfile(
        goalFieldsBefore(profile, found.payload)
      );
      if (!back.ok) return;
      // Undo is a "Keep" of the pace put back.
      setKept(uid, found.from);
      await save(uid, found.from);
      toast.success(
        `Weekly pace back to ${lossPerWeek(found.from, unit)} a week`
      );
    };
    toast.success(`Weekly pace set to ${lossPerWeek(found.to, unit)} a week`, {
      action: { label: "Undo", onClick: () => void undo() },
    });
  }, [found, uid, profile, updateProfile, setKept, save]);

  const open = found !== null && !taking && kept !== null && found.from > kept;
  return {
    offer: open ? found : null,
    reading: (asks && pending) || reading,
    accept,
    keep,
  };
}
