/**
 * The weekly check's fell-behind flag, while it is still about last week
 * (D3).
 *
 * The check sets `pendingFellBehindPrompt` on a person's Monday for the week
 * just ended. Closing the sheet without choosing left it standing, and the
 * app drew it whenever it was there: in a simulation the sheet still said
 * "Last week didn’t go to plan" four weeks later, after three full weeks.
 * So a flag speaks only in the week after its own. Monday's check takes an
 * older one off the plan (`functions/lib/fellBehindWeek.js`), and this is
 * the app's half, for a plan opened before the check has run.
 *
 * Nothing is said either while the runs are eased or off (D2: the plan did
 * it), or once the person has said they will run the race easy, which is the
 * answer the sheet was asking for.
 *
 * Pure and light: Home reads it on every visit.
 */
import type { ProgramState } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import { easyRaceChosen } from "./easyRace";

export type FellBehindPrompt = NonNullable<
  ProgramState["pendingFellBehindPrompt"]
>;

/** The flag the app may show today, or null. */
export function currentFellBehindPrompt(
  programState:
    | Pick<ProgramState, "pendingFellBehindPrompt" | "runPlan" | "easyRaceOn">
    | null
    | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): FellBehindPrompt | null {
  const prompt = programState?.pendingFellBehindPrompt;
  if (!prompt || programState.runPlan?.pause) return null;
  if (easyRaceChosen(programState, programState.runPlan?.raceGoal?.targetDate))
    return null;
  const thisWeek = parseLocalDate(localWeekKey(parseLocalDate(today)));
  return prompt.weekKey === localDateString(addLocalDays(thisWeek, -7))
    ? prompt
    : null;
}

/** Said in place of a realign or rebuild that would give the same week
 *  (`rebuildChangesWeek`), on the sheet, Train and the review. */
export const PLAN_STARTS_HERE = "Your plan already starts from where you are.";
/** The same after a missed week the plan has not eased: it asks for the same
 *  runs, and says so. */
export const WEEK_STAYS =
  "This week’s runs stay as planned. If that’s too much, you can make the week easier.";
