import { sessionOn } from "@/website/home/facts";

/** What the shared card's session lifted: every set of the example week's
 *  Monday, times its weight. */
export const CARD_KG = (sessionOn("mon").exercises ?? []).reduce(
  (sum, lift) => sum + lift.sets * lift.reps * lift.kg,
  0
);
