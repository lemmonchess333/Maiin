/** The job a recap's figure belongs to. */
export type StatJob = "lifting" | "running" | "nutrition" | "achievement";

/** The text step of each job's colour: AA on the page in both themes. */
export const JOB_TEXT: Record<StatJob, string> = {
  lifting: "text-lifting-strong",
  running: "text-running-strong",
  nutrition: "text-nutrition-strong",
  achievement: "text-achievement-strong",
};
