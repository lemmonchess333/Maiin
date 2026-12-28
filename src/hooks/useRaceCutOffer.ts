import { useCallback, useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setDocGuarded } from "@/lib/firestoreWrite";
import { subscribeProgramState } from "@/lib/programStateStore";
import { settleWrite } from "@/lib/settleWrite";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import {
  cutRateKg,
  keptKey,
  lossPerWeek,
  raceAhead,
  resumeCutOffer,
  slowCutOffer,
  SLOWED_RATE_KG,
  type RaceCutAnswers,
  type RaceCutOffer,
} from "@/lib/raceBuildCut";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import type { EffectiveTargets } from "./useEffectiveTargets";
import { goalFieldsBefore } from "./activityLevelSave";
import { useLocalDateKey } from "./useLocalDateKey";
import { useNextRunWeek } from "./useNextRunWeek";
import { usePlannedTraining } from "./usePlannedTraining";
import { loggedTrainingWeek } from "@/lib/targetEvidence";
import { useTrainingFuelData } from "./useTrainingFuelData";

/** `users/{uid}/settings/{this}` (`RaceCutAnswers`). */
export const RACE_CUT_SETTINGS_DOC = "raceCut";

export interface UseRaceCutOffer {
  offer: RaceCutOffer | null;
  /** There may be an ask: next week or the plan is still being worked out,
   *  or what was answered before read. */
  reading: boolean;
  /** The question is this race's, whether it is being worked out, asked or
   *  answered, so nothing else asks about the same pace beside it. */
  owns: boolean;
  accept: () => Promise<void>;
  keep: () => Promise<void>;
}

/**
 * Food's offer to slow a cut the race build's running leaves too little
 * food for, and to go back to the old pace after the race (G2; the rules
 * are `raceBuildCut.ts`'s). The target never moves by itself.
 */
export function useRaceCutOffer(
  targets: Pick<
    EffectiveTargets,
    "everydayTarget" | "adaptiveSource" | "taperActive"
  >
): UseRaceCutOffer {
  const { user, profile, updateProfile } = useAuth();
  const uid = user?.uid ?? null;
  const today = useLocalDateKey();

  const rate = profile ? cutRateKg(profile) : null;
  const race = profile ? raceAhead(profile, today) : null;
  // Either half can only be asked of someone losing weight, so nobody else's
  // plan or answers are read.
  const building =
    rate !== null &&
    rate > SLOWED_RATE_KG &&
    race !== null &&
    !targets.taperActive;
  const slowed = rate === SLOWED_RATE_KG && race === null;
  const slowedUntil = rate === SLOWED_RATE_KG ? race : null;

  const { program, runs, runsLoaded, workoutsLoaded, sessions } =
    useTrainingFuelData(building || slowed ? uid : null, today);
  // Going back is weighed against the plan the person has after the race.
  const { planned, pending } = usePlannedTraining(
    slowed ? profile : null,
    program,
    today
  );
  const { week: next, pending: nextPending } = useNextRunWeek(
    building ? profile : null,
    program,
    runsLoaded ? runs : null,
    today
  );

  const target = targets.everydayTarget;
  const learned = targets.adaptiveSource === "learned";
  const slow = useMemo(
    () =>
      building && profile
        ? slowCutOffer({
            profile,
            target,
            learned,
            today,
            next,
          })
        : null,
    [building, profile, target, learned, today, next]
  );

  /** Whether they are ill or something hurts (`resumeCutOffer`), for the
   *  account it was read of. Unknown until the plan has been read. */
  const [pause, setPause] = useState<{ uid: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!slowed || !uid) return;
    return subscribeProgramState(uid, ({ data, exists, fromCache }) => {
      // This phone holding no plan yet is not the account having none.
      if (!exists && fromCache) return;
      setPause({ uid, on: !!data?.runPlan?.pause });
    });
  }, [slowed, uid]);
  const paused = pause && pause.uid === uid ? pause.on : null;

  /** What was answered before. Read only with something to ask. */
  const [stored, setStored] = useState<{
    uid: string;
    answers: RaceCutAnswers;
  } | null>(null);
  /** The account whose answers could not be read. */
  const [unreadFor, setUnreadFor] = useState<string | null>(null);
  const reads = slow !== null || slowed || slowedUntil !== null;
  useEffect(() => {
    if (!reads || !uid) return;
    let alive = true;
    getDoc(doc(db, "users", uid, "settings", RACE_CUT_SETTINGS_DOC))
      .then((snap) => {
        if (!alive) return;
        setStored({
          uid,
          answers: snap.exists() ? (snap.data() as RaceCutAnswers) : {},
        });
      })
      .catch((err) => {
        // Unknown whether it was answered: say nothing.
        logger.error("[raceCut] settings read failed", err);
        if (alive) setUnreadFor(uid);
      });
    return () => {
      alive = false;
    };
  }, [reads, uid]);

  const answers = stored && stored.uid === uid ? stored.answers : null;
  const trainingPending = !runsLoaded || !workoutsLoaded;
  const offer = useMemo(() => {
    if (!answers || !profile) return null;
    if (slow)
      return answers.kept === keptKey(slow.race, slow.from) ? null : slow;
    return slowed && !pending && !trainingPending && paused !== null
      ? resumeCutOffer({
          profile,
          target,
          learned,
          today,
          answers,
          planned,
          logged: loggedTrainingWeek(sessions, today),
          paused,
        })
      : null;
  }, [
    answers,
    profile,
    slow,
    slowed,
    pending,
    paused,
    target,
    learned,
    today,
    planned,
    sessions,
    trainingPending,
  ]);

  /** Answered on this screen, so the card goes at once. */
  const [answered, setAnswered] = useState<string | null>(null);
  const key = offer && uid ? `${uid}:${offer.kind}:${offer.race}` : null;

  const save = useCallback(
    async (forUid: string, patch: RaceCutAnswers): Promise<boolean> => {
      try {
        await settleWrite(
          setDocGuarded(
            doc(db, "users", forUid, "settings", RACE_CUT_SETTINGS_DOC),
            { ...patch },
            { merge: true }
          ),
          { label: "raceCut" }
        );
        setStored((current) => ({
          uid: forUid,
          answers: {
            ...(current?.uid === forUid ? current.answers : {}),
            ...patch,
          },
        }));
        return true;
      } catch (err) {
        logger.error("[raceCut] answer save failed", err);
        return false;
      }
    },
    []
  );

  // A race moved, or another added, while the cut is slowed: the way back
  // waits for the one ahead now. The plan forgets a race when its recovery
  // ends, so the date is kept here.
  useEffect(() => {
    if (!uid || !slowedUntil || !answers) return;
    if (typeof answers.slowedFrom !== "number") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `save` sets state only once the write has settled
    if (answers.race !== slowedUntil) void save(uid, { race: slowedUntil });
  }, [uid, slowedUntil, answers, save]);

  const keep = useCallback(async () => {
    if (!offer || !uid || !key) return;
    setAnswered(key);
    const patch: RaceCutAnswers =
      offer.kind === "slow"
        ? { kept: keptKey(offer.race, offer.from) }
        : { slowedFrom: null };
    if (!(await save(uid, patch))) {
      setAnswered(null);
      toast.error("Couldn’t save your choice. Try again.");
    }
  }, [offer, uid, key, save]);

  const accept = useCallback(async () => {
    if (!offer || !uid || !key || !profile) return;
    setAnswered(key);
    // First, so the way back is stored before the pace is: "until the race"
    // is a promise. On its own it asks nothing, since the rate has not moved.
    if (
      offer.kind === "slow" &&
      !(await save(uid, { slowedFrom: offer.from, race: offer.race }))
    ) {
      setAnswered(null);
      toast.error("Couldn’t save your choice. Try again.");
      return;
    }
    const saved = await updateProfile(offer.payload);
    if (!saved.ok) {
      setAnswered(null);
      return;
    }
    if (offer.kind === "resume") void save(uid, { slowedFrom: null });
    const unit = resolveBodyWeightUnit(profile.preferredWeightUnit);
    const undo = async () => {
      const back = await updateProfile(
        goalFieldsBefore(profile, offer.payload)
      );
      if (!back.ok) return;
      // Undo is a "Keep" of the pace put back.
      await save(
        uid,
        offer.kind === "slow"
          ? { kept: keptKey(offer.race, offer.from), slowedFrom: null }
          : { slowedFrom: null }
      );
      toast.success(
        `Weekly pace back to ${lossPerWeek(offer.from, unit)} a week`
      );
    };
    toast.success(`Weekly pace set to ${lossPerWeek(offer.to, unit)} a week`, {
      action: { label: "Undo", onClick: () => void undo() },
    });
  }, [offer, uid, key, profile, save, updateProfile]);

  return {
    offer: offer && key !== answered ? offer : null,
    reading:
      nextPending ||
      (reads && answers === null && unreadFor !== uid) ||
      // A way back is stored, and is weighed against the plan as it is now.
      (slowed &&
        typeof answers?.slowedFrom === "number" &&
        (pending || trainingPending || paused === null)),
    // `next` is null until next week is worked out.
    owns: building && (next === null || slow !== null),
    accept,
    keep,
  };
}
