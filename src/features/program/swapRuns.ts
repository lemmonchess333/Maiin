/**
 * A lift swapped "for today" session after session (batch 5): when Finish
 * asks whether to change the plan, and that "Keep my plan" is remembered.
 *
 * A swap for the day starts from what the exercise was last lifted at, and
 * its sets step nothing (`sessionSwap.ts`), so someone who swaps the squat
 * for the leg press every week trains the leg press at one weight for good.
 * In the plan it climbs like any other lift. After three sessions running
 * Finish asks that in place of its usual question; "Keep my plan" is stored
 * with the session's swap and carried on to the next one, so it is asked
 * once and the usual question about that swap stops too.
 *
 * Read from the saved sessions, which hold what was planned and what was
 * done in each slot, so nothing is counted anywhere else and a session
 * deleted is no longer counted.
 */
import type { Workout } from "@/lib/savedWorkouts";
import type { SessionPrescription } from "./sessionCompletion";
import type { SessionSwap } from "./sessionSwap";

/** Sessions running, today's included, before Finish asks to change the
 *  plan: a Tropos heuristic. Two can be a busy rack twice. */
export const SWAP_RUN = 3;

/** One swap, by its slot, its planned lift and what was done instead. */
export interface SwapPair {
  slot?: string;
  planned: string;
  today: string;
}

type SavedSession = Partial<Pick<Workout, "programmeCompletion">>;

/** What one saved session did about the planned lift in one of its slots. */
interface SlotDone {
  slot?: string;
  /** The swap, or null where the planned lift or another was done. */
  swap: SessionSwap | null;
}

/** The slots of a saved session that had `planned` in the plan and a set
 *  done in them. One skipped, cut from a shortened session, or swapped on
 *  another gym's kit says nothing either way. */
function slotsWith(session: SavedSession, { planned, today }: SwapPair) {
  const progression = session.programmeCompletion?.context?.progression;
  const prescription = progression?.prescription;
  if (!progression || !prescription) return [];
  const { exercises, progressionBaseline, swaps } = prescription;
  const found: SlotDone[] = [];
  (progressionBaseline ?? []).forEach((base, index) => {
    if (base?.exerciseId !== planned) return;
    const row = progression.setLogs?.[index];
    const sets = Array.isArray(row) ? row : row?.sets;
    if (!sets?.some((set) => set.completed && set.type !== "warmup")) return;
    const swap = swaps?.find((entry) => entry.index === index);
    if (swap?.otherKit && !swap.planKept) return;
    found.push({
      slot: base.instanceId,
      swap:
        swap && !swap.keep && exercises?.[index]?.exerciseId === today
          ? swap
          : null,
    });
  });
  return found;
}

/** Sessions running with the swap, newest first, over `rows`. */
function running(rows: readonly SlotDone[][]): number {
  let count = 0;
  for (const slots of rows) {
    if (slots.length === 0) continue;
    if (!slots.every((slot) => slot.swap)) break;
    count += 1;
  }
  return count;
}

/**
 * What the saved sessions, newest first, say about a swap made again today.
 *
 * `offer`: today makes three running, in this slot of the plan or over every
 * session that had the lift. Either: someone who swaps only the heavy squat
 * is swapping it every time, and a plan rebuilt with new slots does not
 * start the count again. `inSlotOnly`: only the first is true, so the lift
 * was done as planned on another day and the words name this one.
 *
 * `planKept`: they have been asked about this swap and kept their plan.
 */
export function swapRunOf(
  pair: SwapPair,
  saved: readonly SavedSession[]
): { offer: boolean; inSlotOnly: boolean; planKept: boolean } {
  const rows = saved.map((session) => slotsWith(session, pair));
  const planKept = rows.some((slots) =>
    slots.some((slot) => slot.swap?.planKept)
  );
  const inSlot = pair.slot
    ? running(
        rows.map((slots) => slots.filter((slot) => slot.slot === pair.slot))
      )
    : 0;
  const everywhere = running(rows) + 1 >= SWAP_RUN;
  return {
    offer: !planKept && (everywhere || inSlot + 1 >= SWAP_RUN),
    inSlotOnly: !everywhere,
    planKept,
  };
}

/** What Finish asks next about the session's swaps. */
export interface SwapQuestion {
  /** `plan`: one swap, three sessions running, and whether to change the
   *  plan. `today`: the usual question, about all the rest at once. */
  kind: "plan" | "today";
  /** The places in the session it is about. */
  indexes: number[];
  /** The three sessions are this day's alone: on another day the planned
   *  lift was done. */
  onThisDay?: true;
}

/**
 * The session's swaps as Finish finds them, and its next question, or null
 * with none left. A swap whose plan was kept before is settled with no
 * question, and says so again, so the answer outlives the sessions read.
 * One question at a time: each swap three sessions running on its own, then
 * the usual one about the rest. An exercise the session already has in the
 * plan, or two swaps for the same one, is asked about as usual: put in the
 * plan it would be there twice.
 */
export function finishSwaps(
  prescription: SessionPrescription,
  /** The places in the session with a set done. */
  trained: (index: number) => boolean,
  /** Saved sessions, newest first; null when they could not be read, which
   *  leaves every swap to the usual question. */
  saved: readonly SavedSession[] | null,
  /** The session is on another gym's kit: an answer given before still
   *  holds, and no change of plan is offered. */
  otherKit = false
): { prescription: SessionPrescription; question: SwapQuestion | null } {
  const { swaps = [], exercises, progressionBaseline } = prescription;
  const offers: { index: number; inSlotOnly: boolean }[] = [];
  const usual: number[] = [];
  const settled = swaps.map((swap) => {
    if (swap.keep !== undefined || !trained(swap.index)) return swap;
    const planned = progressionBaseline[swap.index];
    const today = exercises[swap.index];
    const run =
      saved && planned && today
        ? swapRunOf(
            {
              slot: planned.instanceId,
              planned: planned.exerciseId,
              today: today.exerciseId,
            },
            saved
          )
        : null;
    if (run?.planKept) return { ...swap, keep: false, planKept: true as const };
    const alreadyIn =
      progressionBaseline.some((ex) => ex.exerciseId === today?.exerciseId) ||
      swaps.some(
        (other) =>
          other.index !== swap.index &&
          exercises[other.index]?.exerciseId === today?.exerciseId
      );
    if (run?.offer && !otherKit && !alreadyIn)
      offers.push({ index: swap.index, inSlotOnly: run.inSlotOnly });
    else usual.push(swap.index);
    return otherKit && !swap.otherKit
      ? { ...swap, otherKit: true as const }
      : swap;
  });
  const next: SessionPrescription = settled.some((swap, i) => swap !== swaps[i])
    ? { ...prescription, swaps: settled }
    : prescription;
  return {
    prescription: next,
    question:
      offers.length > 0
        ? {
            kind: "plan",
            indexes: [offers[0].index],
            ...(offers[0].inSlotOnly ? { onThisDay: true as const } : {}),
          }
        : usual.length > 0
          ? { kind: "today", indexes: usual }
          : null,
  };
}

/** The session's swaps with one question answered. */
export function answerSwaps(
  prescription: SessionPrescription,
  question: SwapQuestion,
  keep: boolean
): SessionPrescription {
  return {
    ...prescription,
    swaps: (prescription.swaps ?? []).map((swap) =>
      question.indexes.includes(swap.index)
        ? {
            ...swap,
            keep,
            ...(question.kind === "plan" && !keep
              ? { planKept: true as const }
              : {}),
          }
        : swap
    ),
  };
}
