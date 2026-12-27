import { useEffect, useMemo, useState } from "react";
import type { rebuildChangesWeek } from "./rebuildPreview";

type Input = Parameters<typeof rebuildChangesWeek>[0];

/**
 * Whether a realign would give this week other runs (`rebuildChangesWeek`,
 * D3), for a page that doesn't hold the engine: it is loaded only once there
 * is something to ask. Null while it is being worked out, and true when the
 * engine couldn't be loaded, so the offer is never lost to a bad connection.
 */
export function useRebuildChanges(input: Input | null): boolean | null {
  const asking = input !== null;
  const { profile, programState, recentLayoff, recentRuns, today } =
    input ?? {};
  const question = useMemo(
    () =>
      asking && today
        ? {
            profile,
            programState,
            recentLayoff: recentLayoff ?? ("none" as const),
            recentRuns,
            today,
          }
        : null,
    [asking, profile, programState, recentLayoff, recentRuns, today]
  );
  const [answer, setAnswer] = useState<{
    question: Input;
    changes: boolean;
  } | null>(null);
  useEffect(() => {
    if (!question) return;
    let live = true;
    void import("./rebuildPreview")
      .then((engine) => engine.rebuildChangesWeek(question))
      .catch(() => true)
      .then((changes) => {
        if (live) setAnswer({ question, changes });
      });
    return () => {
      live = false;
    };
  }, [question]);
  return question && answer?.question === question ? answer.changes : null;
}
