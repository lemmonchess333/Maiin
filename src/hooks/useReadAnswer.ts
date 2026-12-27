import { useState } from "react";

/** What a read last said: nothing yet, its rows, or that it failed. */
export type ReadAnswer = "none" | "ok" | "failed";

/**
 * What a read last answered, kept while it is asked again. A list being
 * read again after a failure is still a list that didn't load: its rows are
 * empty and its `failed` flag is down, which together look like an account
 * with nothing in it. A refresh of a list that did load keeps "ok", since
 * its rows stay on screen.
 *
 * React's adjust-state-while-rendering pattern, so the answer is right on
 * the render the read lands on.
 */
export function useReadAnswer(loading: boolean, failed: boolean): ReadAnswer {
  const landed: ReadAnswer | null = loading ? null : failed ? "failed" : "ok";
  const [answer, setAnswer] = useState<ReadAnswer>(landed ?? "none");
  if (landed !== null && landed !== answer) setAnswer(landed);
  return landed ?? answer;
}
