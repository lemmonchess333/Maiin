/**
 * A Space post's session snapshot, against the server that accepts it.
 *
 * `functions/lib/spacePostPublish.js` lists the keys a post's `activity`
 * may hold, and writes every post. The composer sends whatever
 * spacePostSnapshot returns. A key the snapshot gains without the server
 * gaining it refuses every post that attaches that kind of session, and
 * only on the device, where the tests are not; a key the server keeps after
 * the snapshot drops it is room for anything.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import {
  SPACE_POST_SNAPSHOT_KEYS,
  spacePostSnapshot,
} from "../spacePostSnapshot";
import type { RecentSession } from "../useRecentSessions";
import { builtInCircuit } from "@/features/circuit/builtInCircuits";
import { circuitWorkoutFields } from "@/lib/circuitCompletion";

const { SNAPSHOT_KEYS, normaliseSpacePost } = createRequire(import.meta.url)(
  "../../../../functions/lib/spacePostPublish.js"
) as {
  SNAPSHOT_KEYS: readonly string[];
  normaliseSpacePost: (
    data: unknown,
    who: { uid: string; spaceIds: string[] }
  ) => { post: { activity: unknown } };
};

const RUN = {
  kind: "run",
  run: {
    id: "r1",
    distance: 10000,
    duration: 3521,
    avgPace: 352,
    elevationGain: 40,
    calories: 640,
    activityType: "run",
    completedAt: new Date(2026, 8, 23, 8),
    relativeEffort: null,
    routePreview: Array.from({ length: 20 }, (_, i) => ({
      lat: 51.5 + i * 0.0025,
      lon: -0.12,
    })),
  },
} as unknown as RecentSession;

const WORKOUT = {
  kind: "workout",
  workout: {
    id: "w1",
    date: "2026-09-22",
    durationMinutes: 50,
    exercises: [
      {
        exerciseId: "squat",
        exerciseName: "Barbell Squat",
        sets: [{ setNumber: 1, reps: 5, weightKg: 80 }],
      },
    ],
  },
} as unknown as RecentSession;

/** A finished 10-minute circuit, as the composer's recent sessions hold
 *  it. */
const TEN_MINUTE = builtInCircuit({ kit: "minimal", minutes: 10 });
const CIRCUIT = {
  kind: "workout",
  workout: {
    id: "free-c1",
    ...circuitWorkoutFields({
      uid: "u1",
      completionId: "c1",
      startedAt: new Date(2026, 8, 22, 7).getTime(),
      circuit: TEN_MINUTE,
      outcome: {
        intervalsDone: 10,
        roundsDone: 2,
        workSecondsDone: 400,
        activeSeconds: 580,
        finished: true,
      },
      bodyweightKg: 70,
    }),
  },
} as unknown as RecentSession;

describe("a Space post's session — the snapshot and the server agree", () => {
  it("lists the same keys", () => {
    expect([...SPACE_POST_SNAPSHOT_KEYS].sort()).toEqual(
      [...SNAPSHOT_KEYS].sort()
    );
  });

  it("writes only keys on the list, and between a run, a lift and a circuit every one of them", () => {
    const written = new Set<string>();
    for (const session of [RUN, WORKOUT, CIRCUIT]) {
      for (const keepRouteEnds of [true, false]) {
        const keys = Object.keys(
          spacePostSnapshot(session, { keepRouteEnds, zones: [] })
        );
        for (const key of keys) {
          expect(SNAPSHOT_KEYS, `${key} is written but not allowed`).toContain(
            key
          );
          written.add(key);
        }
      }
    }
    expect([...written].sort()).toEqual([...SNAPSHOT_KEYS].sort());
  });

  it("is taken whole by the server, which writes the post", () => {
    for (const session of [RUN, WORKOUT, CIRCUIT]) {
      const activity = JSON.parse(
        JSON.stringify(
          spacePostSnapshot(session, { keepRouteEnds: true, zones: [] })
        )
      );
      expect(
        normaliseSpacePost(
          { spaceId: "runners", postId: "p1", body: "Done.", activity },
          { uid: "u1", spaceIds: ["runners"] }
        ).post.activity
      ).toEqual(activity);
    }
  });

  it("snapshots a circuit (Circ1) by its moves, marked as moves, on the list's keys", () => {
    const snapshot = spacePostSnapshot(CIRCUIT, {
      keepRouteEnds: false,
      zones: [],
    });
    expect(snapshot).toMatchObject({
      type: "workout",
      totalVolume: 0,
      exerciseCount: TEN_MINUTE.moves.length,
      duration: 600,
      circuit: true,
    });
    for (const key of Object.keys(snapshot))
      expect(SNAPSHOT_KEYS).toContain(key);
    // A lift carries no mark.
    expect(
      spacePostSnapshot(WORKOUT, { keepRouteEnds: false, zones: [] })
    ).not.toHaveProperty("circuit");
  });
});
