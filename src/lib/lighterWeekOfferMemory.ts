/**
 * What a phone remembers of the lighter-week offer it drew, so Train can
 * draw it in place on the next visit before the week's figures are read.
 *
 * The offer (`lighterWeekOffer`) waits on the performance read, which
 * answers after the day's list is drawn. So on every visit its banner
 * opened above the list and pushed it down. The read cannot be known
 * sooner, but what it said earlier in the week can: once an offer has
 * been drawn, the week it was drawn in and its sentence are kept here,
 * per account. On a later visit that week Train draws the same banner at
 * once, the height it will be, and the read then keeps it (nothing
 * moves) or takes it away (it closes, and is forgotten).
 *
 * What is kept is a guess at what the read will say again, never a
 * decision: nothing is drawn from it once the read has answered, when it
 * was dismissed, or when the plan itself rules an offer out.
 *
 * The rules are pure. The two functions at the foot are the only ones
 * that touch the phone's storage.
 */
import { readString, remove, writeString } from "./localStore";

/** The offer as this phone last drew it. */
export interface RememberedLighterWeekOffer {
  /** The week it was drawn in: the key its dismissal is kept under. */
  week: string;
  /** Its sentence as drawn, so the banner is the height it will be. */
  reason: string;
}

/**
 * A stored record read for one week. Nothing when there is none, when it
 * is another week's, or when it cannot be read.
 */
export function rememberedLighterWeekOffer(
  record: string | null,
  week: string
): RememberedLighterWeekOffer | null {
  if (!record) return null;
  let stored: unknown;
  try {
    stored = JSON.parse(record);
  } catch {
    return null;
  }
  if (typeof stored !== "object" || stored === null) return null;
  const { week: storedWeek, reason } = stored as Record<string, unknown>;
  if (storedWeek !== week || typeof reason !== "string") return null;
  return { week, reason };
}

/**
 * The offer Train draws: the read's own answer once it is in, and until
 * then the one remembered for this week, while it has not been dismissed
 * and the plan still allows one (`lighterWeekOfferCanStand`).
 */
export function lighterWeekOfferToDraw(input: {
  /** The week's figures have not answered: still loading, or failed. */
  unread: boolean;
  /** The read's answer (`lighterWeekOffer`); null while unread. */
  offer: { reason: string } | null;
  remembered: RememberedLighterWeekOffer | null;
  /** This week's offer was dismissed. */
  dismissed: boolean;
  canStand: boolean;
}): { reason: string } | null {
  if (!input.unread) return input.offer;
  if (input.dismissed || !input.canStand) return null;
  return input.remembered;
}

/**
 * What the phone keeps after a draw: a record to store, null to forget
 * what it has, or undefined to leave it.
 *
 * A dismissal forgets at once. An unread week says nothing either way,
 * so what is kept stays. A read with an offer keeps it, with the
 * sentence it has now; a read with none forgets.
 */
export function lighterWeekOfferToKeep(input: {
  unread: boolean;
  offer: { reason: string } | null;
  dismissed: boolean;
  week: string;
}): string | null | undefined {
  if (input.dismissed) return null;
  if (input.unread) return undefined;
  if (!input.offer) return null;
  const kept: RememberedLighterWeekOffer = {
    week: input.week,
    reason: input.offer.reason,
  };
  return JSON.stringify(kept);
}

/** Per account: two people on one phone each have their own. */
function memoryKey(uid: string): string {
  return `${uid}:tropos.train.lighterWeekOffer`;
}

/** The record this phone holds for the account, as stored. */
export function readLighterWeekOfferRecord(uid: string): string | null {
  return readString(memoryKey(uid));
}

/** Stores what `lighterWeekOfferToKeep` answered; undefined changes nothing. */
export function keepLighterWeekOfferRecord(
  uid: string,
  keep: string | null | undefined
): void {
  if (keep === undefined) return;
  if (keep === null) remove(memoryKey(uid));
  else writeString(memoryKey(uid), keep);
}
