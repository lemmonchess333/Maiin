import type { GoalSpaceEvent } from "./goalSpaceTypes";

/** The same event reads the same way in the confirmation and timeline. */
export const EVENT_COPY: Record<
  Exclude<GoalSpaceEvent["kind"], "weekly_check_in">,
  string
> = {
  joined: "joined the circle",
  session_completed: "completed a session",
  milestone: "hit a milestone",
  needs_support: "would appreciate a nudge",
  routine_shared: "shared a routine",
};
