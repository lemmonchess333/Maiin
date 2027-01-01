import { useMemo, useState } from "react";
import { usePrivacyZones } from "@/hooks/usePrivacyZones";
import { ROUTE_WITHHELD_NOTE } from "@/lib/privacyZones";
import { spacePostSnapshot } from "./spacePostSnapshot";
import type { RecentSession } from "./useRecentSessions";

export const sessionKey = (s: RecentSession) =>
  s.kind === "run" ? `run:${s.run.id}` : `workout:${s.workout.id}`;

/**
 * A draft follows one session, even when uploads change the sort order.
 * Keep its identity, not a stale copy of the writer's private run.
 * null means a deliberate choice of no session. undefined waits for the first.
 */
export function useSpaceAttachment(
  sessions: RecentSession[],
  attachLatest: boolean,
  keepRouteEnds: boolean
) {
  const [selected, select] = useState<string | null | undefined>(
    attachLatest ? undefined : null
  );
  if (selected === undefined && sessions.length)
    select(sessionKey(sessions[0]));
  const session = sessions.find((s) => sessionKey(s) === selected);
  const missing = !!selected && !session;

  // The switch can only narrow the runner's saved settings. Its choice
  // survives a change of Space or session, and ends with the draft.
  const [omitRoute, setOmitRoute] = useState(false);
  const privacy = usePrivacyZones();
  const zones = privacy.loading || privacy.error ? null : privacy.zones;
  const preview = useMemo(
    () => session && spacePostSnapshot(session, { keepRouteEnds, zones }),
    [session, keepRouteEnds, zones]
  );
  const canInclude = !!preview?.routePreview;
  const activity =
    omitRoute && canInclude && session
      ? spacePostSnapshot(session, { keepRouteEnds, zones: null })
      : preview;

  // Recheck the randomised privacy cut on each attempt, including retries.
  // A trace withheld in the preview must never appear in the payload.
  const forPost = () =>
    session && activity?.routePreview
      ? spacePostSnapshot(session, { keepRouteEnds, zones })
      : activity;
  const routeNotice =
    session?.kind === "run" && session.run.routePreview?.length && !zones
      ? privacy.error
        ? ROUTE_WITHHELD_NOTE
        : "Checking route privacy. If you post now, the route stays private."
      : null;
  return {
    session,
    selected,
    select,
    missing,
    activity,
    forPost,
    canInclude,
    routeNotice,
    omitRoute,
    setOmitRoute,
  };
}
