import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import { lowTargetOffer, type LowTargetOffer } from "@/lib/lowTarget";
import { lossPerWeek } from "@/lib/raceBuildCut";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import { goalFieldsBefore } from "./activityLevelSave";
import type { EffectiveTargets } from "./useEffectiveTargets";

/** `users/{uid}/settings/{this}` = `{ kept }`, the kg a week "Keep this
 *  pace" was tapped on. */
export const LOW_TARGET_SETTINGS_DOC = "lowTarget";

export interface UseLowTargetOffer {
  offer: LowTargetOffer | null;
  accept: () => Promise<void>;
  keep: () => Promise<void>;
}

/**
 * Food's line for a target under what the person uses at rest, and the
 * slower pace it offers (`lowTarget.ts` holds the rules). Not in a race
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
  const found = useMemo(
    () =>
      profile && !targets.taperActive
        ? lowTargetOffer({ profile, target, learned })
        : null,
    [profile, target, learned, targets.taperActive]
  );

  /** The pace kept. Read only with something to say. */
  const [stored, setStored] = useState<{ uid: string; kept: number } | null>(
    null
  );
  const asking = found !== null;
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
      });
    return () => {
      alive = false;
    };
  }, [asking, uid]);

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
    const before = stored;
    // At once, so the line goes with the tap.
    setStored({ uid, kept: found.from });
    if (!(await save(uid, found.from))) {
      setStored(before);
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [found, uid, stored, save]);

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
      setStored({ uid, kept: found.from });
      await save(uid, found.from);
      toast.success(
        `Weekly pace back to ${lossPerWeek(found.from, unit)} a week`
      );
    };
    toast.success(`Weekly pace set to ${lossPerWeek(found.to, unit)} a week`, {
      action: { label: "Undo", onClick: () => void undo() },
    });
  }, [found, uid, profile, updateProfile, save]);

  const open =
    found !== null &&
    !taking &&
    stored?.uid === uid &&
    found.from > stored.kept;
  return { offer: open ? found : null, accept, keep };
}
