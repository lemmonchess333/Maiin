import { isAutomated } from "@/lib/launchSplash";
import { readString } from "@/lib/localStore";

/** Set to "on" in localStorage, a capture spec lets the 3-2-1 before a
 *  session's first set count under automation, where it otherwise never
 *  does (as the guide and the launch animation never show): every other
 *  spec opens a session on its first set, with nothing over it. */
export const COUNT_IN_UNDER_AUTOMATION_KEY = "tropos-count-in-under-automation";

/** Whether a session opened from Start counts 3-2-1 before its first
 *  set: one that resumes a draft, or has nothing in it yet, does not. */
export function countsIn(input: {
  asked: boolean;
  resumed: boolean;
  exercises: number;
  nav: Pick<Navigator, "webdriver"> | undefined;
  automationFlag: string | null;
}): boolean {
  if (!input.asked || input.resumed || input.exercises === 0) return false;
  return !isAutomated(input.nav) || input.automationFlag === "on";
}

/** `countsIn` for this browser. */
export function countsInHere(input: {
  asked: boolean;
  resumed: boolean;
  exercises: number;
}): boolean {
  return countsIn({
    ...input,
    nav: typeof navigator === "undefined" ? undefined : navigator,
    automationFlag: readString(COUNT_IN_UNDER_AUTOMATION_KEY),
  });
}
