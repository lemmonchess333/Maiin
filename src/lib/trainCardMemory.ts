/**
 * Whether Train opens on its short card or its tall one, for the
 * placeholder that holds the card's place while the plan is read.
 *
 * A lift's card is a third of a phone's height and every other day's is
 * 120 px taller (§14ay), and which one a day opens on is the plan's to say.
 * So the phone keeps what Train opened on each weekday, per account, as
 * Home keeps its session card's height (`useRememberedHeight`), and the
 * placeholder is that one the next time. A weekday it has not opened on
 * goes by the profile: a week with no lift in it never opens on the short
 * card.
 */
import type { UserProfile } from "@/lib/auth";
import { readString, scopedKey, writeString } from "./localStore";

type TrainCard = "short" | "tall";

/** Seven keys an account. The weekday comes as a number, so the route's
 *  placeholder, which every launch loads, brings no date helpers in. */
const cardKey = (uid: string, weekday: number) =>
  scopedKey(`tropos.train.card.${weekday}`, uid);

export function rememberedTrainCard(
  profile: Partial<Pick<UserProfile, "uid" | "weekSchedule">> | null,
  /** As `Date.getDay()`: Sunday is 0. */
  weekday: number
): TrainCard {
  const kept = profile?.uid ? readString(cardKey(profile.uid, weekday)) : null;
  if (kept === "short" || kept === "tall") return kept;
  const week = profile?.weekSchedule;
  return week?.length === 7 &&
    !week.some((day) => day.type === "lift" || day.type === "both")
    ? "tall"
    : "short";
}

export function keepTrainCard(
  uid: string,
  weekday: number,
  card: TrainCard
): void {
  const key = cardKey(uid, weekday);
  if (readString(key) !== card) writeString(key, card);
}
