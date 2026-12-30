/**
 * The session a Space post carries: a snapshot of a logged run or lift,
 * taken when the post is written, so the post draws without reading the
 * session again (the feed's idiom). A workout carries its volume,
 * exercise count and movement categories; a run its distance, pace and a
 * downsampled route.
 *
 * The server accepts only these keys on a post's `activity`
 * (functions/lib/spacePostPublish.js), so a key added here without one
 * there refuses every post that carries it. spacePostSnapshot.cross.test.ts
 * pins the two lists equal. It also cuts the route again, by the poster's
 * settings as they are when it is published (functions/lib/sharedRoute.js).
 */
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import { liftPostLeadExerciseId } from "@/lib/liftPost";
import { workoutCircuit } from "@/features/circuit/savedCircuit";
import { hideRouteEnds } from "@/lib/shareCard/polyline";
import { applyPrivacyZones, type PrivacyZone } from "@/lib/privacyZones";
import { sampleRoute, splitRouteSegments } from "@/lib/routeSegments";
import { workoutTonnageKg } from "@/hooks/useWorkouts";
import type { SpacePostActivitySnapshot } from "./spaceTypes";
import type { RecentSession } from "./useRecentSessions";

/** Every key a snapshot may hold, as the server lists them. */
export const SPACE_POST_SNAPSHOT_KEYS = [
  "type",
  "distance",
  "avgPace",
  "duration",
  "elevationGain",
  "routePreview",
  "routeEnds",
  "totalVolume",
  "exerciseCount",
  "muscleGroups",
  "leadExerciseId",
  "circuit",
] as const satisfies readonly (keyof SpacePostActivitySnapshot)[];

/** Route points cap for the snapshot — bounds the post doc size while
 *  keeping the RouteScene silhouette intact. */
const ROUTE_POINTS_MAX = 40;

/** How a run's route is shared. `keepRouteEnds` is the poster's choice to
 *  show where a run started and finished. `zones` is the poster's privacy
 *  zones as they are now, or null while they are loading or could not be
 *  read, which shares no route at all. */
export interface SnapshotRouteOptions {
  keepRouteEnds: boolean;
  zones: PrivacyZone[] | null;
}

/** The snapshot of `a`. */
export function spacePostSnapshot(
  a: RecentSession,
  { keepRouteEnds, zones }: SnapshotRouteOptions
): SpacePostActivitySnapshot {
  if (a.kind === "run") {
    const r = a.run;
    // Any signed-in account can read a space post. The stored route was cut
    // with the zones the run was saved under, so the zones as they are now
    // are cut again here, as every other way of sharing a run does; then
    // the ends are trimmed, as a run shared to the feed trims them.
    const zoned =
      r.routePreview && zones ? applyPrivacyZones(r.routePreview, zones) : null;
    const route = zoned && !keepRouteEnds ? hideRouteEnds(zoned) : zoned;
    // Held to the zones again as it will be drawn: a sample's straight
    // lines can cross one the run went round.
    const sampled =
      route && zones
        ? applyPrivacyZones(sampleRoute(route, ROUTE_POINTS_MAX), zones)
        : null;
    const drawable =
      !!sampled &&
      splitRouteSegments(sampled).some((piece) => piece.length > 1);
    return {
      type: "run",
      distance: r.distance,
      avgPace: r.avgPace,
      duration: r.duration,
      elevationGain: r.elevationGain,
      ...(sampled && drawable
        ? {
            routePreview: sampled,
            routeEnds: keepRouteEnds ? "shown" : "hidden",
          }
        : {}),
    };
  }
  const w = a.workout;
  // A circuit (Circ1) has no exercises: its moves are counted, marked as
  // moves for the card, and its first drawn move leads, as a lift's first
  // drawn lift does.
  const circuit = workoutCircuit(w);
  if (circuit) {
    const leadExerciseId = liftPostLeadExerciseId(circuit.moves);
    return {
      type: "workout",
      totalVolume: 0,
      exerciseCount: circuit.moves.length,
      muscleGroups: [],
      duration: w.durationMinutes * 60,
      ...(leadExerciseId ? { leadExerciseId } : {}),
      circuit: true,
    };
  }
  const categories = Array.from(
    new Set(
      w.exercises.map((ex) =>
        inferMovementCategory(ex.exerciseName, ex.exerciseId)
      )
    )
  );
  const leadExerciseId = liftPostLeadExerciseId(
    w.exercises.map((ex) => ({
      exerciseId: ex.exerciseId,
      name: ex.exerciseName,
    }))
  );
  return {
    type: "workout",
    totalVolume: Math.round(workoutTonnageKg(w)),
    exerciseCount: w.exercises.length,
    muscleGroups: categories,
    duration: w.durationMinutes * 60,
    ...(leadExerciseId ? { leadExerciseId } : {}),
  };
}
