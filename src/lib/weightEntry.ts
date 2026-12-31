import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  deleteField,
  type Transaction,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { decimalPoint } from "@/lib/decimalText";
import { lbToKg } from "@/lib/weightUnits";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  learnedTargetForGoal,
  losesBelowDeficitBmi,
  type GoalWeightPersistPayload,
} from "@/lib/goalWeightPlan";
import {
  weighInProfilePatch,
  type WeighInProfileInputs,
} from "@/lib/bodyweightLogs";
import { readString, writeString, remove, scopedKey } from "@/lib/localStore";
import { notePlanMoved } from "@/lib/deficitStopped";
import { resolveProgramGoalMirror } from "@/lib/resolveProgramGoalMirror";
import type { FitnessGoal } from "@/lib/tdee";

export function parseWeightEntry(
  value: string,
  unit: "kg" | "lbs"
): number | null {
  if (!/^\d+(?:[.,]\d+)?$/.test(value.trim())) return null;
  const amount = Number(decimalPoint(value));
  const kg = unit === "lbs" ? lbToKg(amount) : amount;
  return Number.isFinite(kg) && kg >= 20 && kg <= 350 ? kg : null;
}
export function validWeightDate(date: string, today = localDateString()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return false;
  const d = new Date(`${date}T12:00:00`);
  return Number.isFinite(d.getTime()) && localDateString(d) === date;
}
interface WeightReceipt {
  before: Record<string, unknown> | null;
  profileBefore: Record<string, unknown>;
  /** What the profile was given; null for a field taken off it. */
  mirror: Record<string, unknown> | null;
  targetCalories: number | null;
  goal: string | null;
  /** The lifting plan's copy of the goal, where this entry changed it. */
  liftGoalBefore?: FitnessGoal;
}

/** Whether the stored value still holds everything `written` put there: a
 *  map is merged in, so it may carry keys of its own beside them. */
function holds(stored: unknown, written: unknown): boolean {
  if (written === null) return stored == null;
  if (typeof written !== "object") return stored === written;
  if (stored === null || typeof stored !== "object") return false;
  return Object.entries(written).every(([k, v]) =>
    holds((stored as Record<string, unknown>)[k], v)
  );
}

/** The goal an entry left the plan on, when it moved the plan
 *  (`weighInProfilePatch`); null for any other. */
const goalMovedTo = (receipt: WeightReceipt | undefined) =>
  (receipt?.mirror?.program as { goal?: FitnessGoal } | undefined)?.goal ??
  null;

/** The loss a weigh-in took someone off, kept on that weigh-in: 45 typed for
 *  65 ends one, and finding the slip has to give it back. */
interface EndedLoss {
  /** The plan before, with the weight it had. */
  was: Record<string, unknown>;
  /** The plan the weigh-in left. */
  now: Record<string, unknown>;
}

/** What says the plan is still the one left. The goal weight does not: it
 *  goes up with the weight there (`goalRisenWith`). */
const PLAN_KEYS = ["weeklyRateKg", "program", "targetCalories"] as const;

/** The plan before `ended`, while the one it left is still in force: a plan
 *  the person has chosen since is theirs. */
function lossToGiveBack(
  current: Record<string, unknown>,
  ended: EndedLoss | null | undefined
): Record<string, unknown> | null {
  if (!ended || !PLAN_KEYS.every((k) => holds(current[k], ended.now[k])))
    return null;
  if (holds(current.adaptiveCapState, ended.now.adaptiveCapState ?? null))
    return ended.was;
  // The learned target has moved on, so it is this one that takes the loss.
  const learned = learnedTargetForGoal(
    current,
    ended.was as unknown as GoalWeightPersistPayload
  );
  const was = { ...ended.was };
  delete was.adaptiveCapState;
  return learned ? { ...was, adaptiveCapState: learned } : was;
}

/** Nobody puts on this much between two weigh-ins this close together, so
 *  the lower one, with the weights either side of it alike, was a slip. */
const SLIP_KG = 5;
const SLIP_DAYS = 14;

/** The loss the weigh-in before this one ended, where `kg` shows that one
 *  was mistyped. Somebody who was under a BMI of 18.5 and has put a little
 *  back on is not that, and keeps the plan they were moved to. */
async function lossEndedBySlip(
  tx: Transaction,
  uid: string,
  date: string,
  kg: number,
  current: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  if (kg - Number(current.weightKg) < SLIP_KG) return null;
  const day = parseLocalDate(date);
  const rows = await Promise.all(
    Array.from({ length: SLIP_DAYS }, (_, i) =>
      tx.get(
        doc(
          db,
          "users",
          uid,
          "bodyweightLogs",
          localDateString(addLocalDays(day, -1 - i))
        )
      )
    )
  );
  const last = rows.find((row) => row.exists())?.data();
  const loss = lossToGiveBack(current, last?.endedLoss as EndedLoss);
  return loss && Math.abs(kg - Number(loss.weightKg)) < SLIP_KG ? loss : null;
}

/** What the profile takes from a weigh-in, on the plan given back where
 *  there is one; null for no write. */
function weighedPlan(
  current: Record<string, unknown>,
  loss: Record<string, unknown> | null,
  kg: number
): WeightReceipt["mirror"] {
  const patch = weighInProfilePatch(
    { ...current, ...loss } as WeighInProfileInputs,
    kg
  );
  return patch || loss ? { ...loss, ...patch } : null;
}

/** `null` in a receipt is a field that was not there. */
const asWritten = (fields: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, v ?? deleteField()])
  );
/** A receipt written by an older build also mirrored the day's carbs and
 *  fat to the profile. Both are retired (App1 Q24) and may already be
 *  stripped, so an undo neither compares nor restores them. */
const RETIRED_MIRROR_KEYS = ["targetCarbs", "targetFat"];

/** The retry receipt is bounded: retain the previous row, without nesting
 * its own receipt. An uncertain response can then recover the original undo. */
export async function saveWeightEntry(
  uid: string,
  date: string,
  kg: number,
  queuedId?: string
) {
  if (!validWeightDate(date) || !Number.isFinite(kg) || kg < 20 || kg > 350)
    throw new Error("Check the weight and date.");
  const key = scopedKey(`tropos-weight-retry:${date}:${kg}`, uid);
  const editId = queuedId ?? readString(key) ?? crypto.randomUUID();
  if (!writeString(key, editId))
    throw new Error(
      "Couldn’t keep this entry for retry. Check device storage."
    );
  const ref = doc(db, "users", uid, "bodyweightLogs", date);
  const profileRef = doc(db, "users", uid);
  const programRef = doc(db, "users", uid, "programState", "current");
  const today = date === localDateString();
  const newest = today
    ? date
    : (
        await getDocs(
          query(
            collection(db, "users", uid, "bodyweightLogs"),
            orderBy("date", "desc"),
            limit(1)
          )
        )
      ).docs[0]?.data().date;
  const receipt = await runTransaction(db, async (tx) => {
    if (auth.currentUser?.uid !== uid)
      throw new Error("Sign in again before logging weight.");
    const [row, profile] = await Promise.all([tx.get(ref), tx.get(profileRef)]);
    if (row.data()?.editId === editId)
      return row.data()!.editReceipt as WeightReceipt;
    const before = row.exists() ? { ...row.data() } : null;
    if (before) delete before.editReceipt;
    const current = profile.data() ?? {};
    /* Today's weigh-in is the profile's weight. So is the last one there
       is, where the profile has it: correcting it the day after counts as
       much as on the day. An earlier one leaves the profile alone. */
    const counts =
      profile.exists() &&
      (today || (date === newest && before?.weight === current.weightKg));
    // The right weight over the slip, or the next weigh-in that shows it up.
    let loss = lossToGiveBack(current, before?.endedLoss as EndedLoss);
    if (!loss && today)
      loss = await lossEndedBySlip(tx, uid, date, kg, current);
    // An earlier entry put right gives the loss back at the weight since,
    // unless it ends it all the same.
    if (
      !counts &&
      loss &&
      losesBelowDeficitBmi({ ...current, ...loss, weightKg: kg })
    )
      loss = null;
    const mirror =
      counts || loss
        ? weighedPlan(current, loss, counts ? kg : Number(current.weightKg))
        : null;
    // The goal is stored twice, on the profile and on the lifting plan
    // (`resolveProgramGoalMirror`), so a plan that moves writes both.
    const goal = goalMovedTo({ mirror } as WeightReceipt);
    const liftGoalBefore = goal
      ? ((await tx.get(programRef)).data()?.goal as FitnessGoal | undefined)
      : undefined;
    const liftGoal = goal
      ? resolveProgramGoalMirror(goal, liftGoalBefore)
      : null;
    const profileBefore = Object.fromEntries(
      Object.keys(mirror ?? {}).map((k) => [k, current[k] ?? null])
    );
    const editReceipt: WeightReceipt = {
      before,
      profileBefore,
      mirror,
      targetCalories: current.targetCalories ?? null,
      goal: current.program?.goal ?? null,
      ...(liftGoal && { liftGoalBefore }),
    };
    const kept = { ...before };
    delete kept.endedLoss;
    const endedLoss: EndedLoss | null =
      mirror && goal === "recomp"
        ? { was: loss ?? profileBefore, now: mirror }
        : null;
    tx.set(ref, {
      ...kept,
      ...(endedLoss && { endedLoss }),
      date,
      weight: kg,
      source: "manual",
      editId,
      editReceipt,
      updatedAt: serverTimestamp(),
    });
    // Merged, so a map such as `program` keeps the keys not written here.
    if (mirror) tx.set(profileRef, asWritten(mirror), { merge: true });
    if (liftGoal) tx.update(programRef, { goal: liftGoal });
    return editReceipt;
  });
  if (!receipt)
    throw new Error("This entry has changed. Review your weight history.");
  const movedTo = goalMovedTo(receipt);
  if (movedTo) notePlanMoved(uid, movedTo);
  if (!remove(key))
    throw new Error("Weight saved. Free device storage before retrying.");
  return () => restoreWeightEntry(uid, date, kg, editId, receipt);
}

/** A queued Undo recovers the original receipt after reload. A newer edit
 * is preserved; replaying an already-landed Undo is harmless. */
export async function restoreWeightEntry(
  uid: string,
  date: string,
  kg: number,
  editId: string,
  expectedReceipt?: WeightReceipt
) {
  const ref = doc(db, "users", uid, "bodyweightLogs", date);
  const profileRef = doc(db, "users", uid);
  const programRef = doc(db, "users", uid, "programState", "current");
  const backTo = await runTransaction(db, async (tx) => {
    if (auth.currentUser?.uid !== uid)
      throw new Error("Sign in again before undoing.");
    const [row, profile] = await Promise.all([tx.get(ref), tx.get(profileRef)]);
    if (
      row.data()?.editId !== editId ||
      row.data()?.weight !== kg ||
      row.data()?.source !== "manual"
    ) {
      if (!expectedReceipt) return null;
      throw new Error(
        "A newer weight is saved. Open your history to correct it."
      );
    }
    const receipt =
      expectedReceipt ?? (row.data()?.editReceipt as WeightReceipt | undefined);
    if (!receipt)
      throw new Error("The previous weight could not be recovered.");
    const liftGoal = goalMovedTo(receipt)
      ? ((await tx.get(programRef)).data()?.goal as FitnessGoal | undefined)
      : undefined;
    if (receipt.before) tx.set(ref, receipt.before);
    else tx.delete(ref);
    const current = profile.data() ?? {};
    const mirror = receipt.mirror
      ? Object.entries(receipt.mirror).filter(
          ([k]) => !RETIRED_MIRROR_KEYS.includes(k)
        )
      : [];
    const unchanged =
      mirror.length > 0 && mirror.every(([k, v]) => holds(current[k], v));
    // What the weigh-in itself left behind, for the check below.
    const targetAfter =
      receipt.mirror?.targetCalories ?? receipt.targetCalories;
    const goalAfter = goalMovedTo(receipt) ?? receipt.goal;
    if (unchanged) {
      const restore: Record<string, unknown> = {};
      for (const [k] of mirror)
        restore[k] = receipt.profileBefore[k] ?? deleteField();
      // If nutrition settings changed, restore the anchor but recompute its
      // dependent protein using today's settings rather than an old split.
      if (
        (current.targetCalories ?? null) !== targetAfter ||
        (current.program?.goal ?? null) !== goalAfter
      ) {
        delete restore.targetProtein;
        if (typeof receipt.profileBefore.weightKg === "number")
          Object.assign(
            restore,
            weighInProfilePatch(
              current as WeighInProfileInputs,
              receipt.profileBefore.weightKg
            )
          );
      }
      tx.update(profileRef, restore);
      if (receipt.liftGoalBefore && liftGoal === goalAfter)
        tx.update(programRef, { goal: receipt.liftGoalBefore });
      return goalMovedTo(receipt) && receipt.goal;
    }
    // The profile has moved on. The weight goes back to the one before,
    // unless there is a weigh-in since; so does a loss this entry ended,
    // unless the person has chosen a plan since.
    if (!goalMovedTo(receipt)) return null;
    const loss = lossToGiveBack(current, row.data()?.endedLoss as EndedLoss);
    const isLast = current.weightKg === receipt.mirror?.weightKg;
    const weight = isLast ? receipt.profileBefore.weightKg : current.weightKg;
    if (typeof weight !== "number" || (!isLast && !loss)) return null;
    const plan = weighedPlan(current, loss, weight);
    if (plan) tx.set(profileRef, asWritten(plan), { merge: true });
    const goal = goalMovedTo({ mirror: plan } as WeightReceipt);
    const liftTo = goal && resolveProgramGoalMirror(goal, liftGoal);
    if (liftTo) tx.update(programRef, { goal: liftTo });
    return goal;
  });
  if (backTo) notePlanMoved(uid, backTo);
}

/** Recover the latest write receipt for the editor, without an expiring toast. */
export async function readWeightCorrection(uid: string, date: string) {
  const row = await getDoc(doc(db, "users", uid, "bodyweightLogs", date));
  const data = row.data();
  if (auth.currentUser?.uid !== uid) return null;
  if (!data || typeof data.weight !== "number") return null;
  return {
    kg: data.weight,
    editId:
      typeof data.editId === "string" && data.editReceipt ? data.editId : null,
    removesEntry: !!data.editReceipt && !data.editReceipt.before,
  };
}
