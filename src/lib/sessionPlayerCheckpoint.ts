import type { SessionSegment } from "./runSegments";

export type SessionDistanceMode = "gps" | "manual";

export interface SessionAnchor {
  readonly elapsed: number;
  readonly distance: number;
}

/** Optional extension to run-resume v2; old time/route snapshots stay valid. */
export interface SessionPlayerCheckpoint {
  readonly version: 1;
  readonly signature: string;
  readonly index: number;
  /** Includes the current start, or the terminal boundary when complete. */
  readonly segmentStarts: readonly SessionAnchor[];
}

/** Execution identity excludes unit labels, rotated cue copy and presentation. */
export function sessionPlayerSignature(
  segments: readonly SessionSegment[],
  distanceMode: SessionDistanceMode = "gps"
): string {
  return JSON.stringify([
    distanceMode,
    segments.map((segment) => [
      segment.type,
      segment.target.kind,
      segment.target.kind === "distance"
        ? segment.target.meters
        : segment.target.seconds,
      segment.rep ?? null,
      segment.totalReps ?? null,
    ]),
  ]);
}

function isAnchor(value: unknown): value is SessionAnchor {
  if (!value || typeof value !== "object") return false;
  const anchor = value as Record<string, unknown>;
  return (
    typeof anchor.elapsed === "number" &&
    Number.isFinite(anchor.elapsed) &&
    anchor.elapsed >= 0 &&
    typeof anchor.distance === "number" &&
    Number.isFinite(anchor.distance) &&
    anchor.distance >= 0
  );
}

/** Invalid optional coaching data must never discard the base run snapshot. */
export function parseSessionPlayerCheckpoint(
  value: unknown
): SessionPlayerCheckpoint | null {
  if (!value || typeof value !== "object") return null;
  const checkpoint = value as Record<string, unknown>;
  if (
    checkpoint.version !== 1 ||
    typeof checkpoint.signature !== "string" ||
    !Number.isInteger(checkpoint.index) ||
    (checkpoint.index as number) < 0 ||
    !Array.isArray(checkpoint.segmentStarts) ||
    checkpoint.segmentStarts.length !== (checkpoint.index as number) + 1 ||
    !checkpoint.segmentStarts.every(isAnchor)
  ) {
    return null;
  }
  const starts = checkpoint.segmentStarts as SessionAnchor[];
  if (starts[0].elapsed !== 0 || starts[0].distance !== 0) return null;
  if (
    starts.some(
      (anchor, i) =>
        i > 0 &&
        (anchor.elapsed < starts[i - 1].elapsed ||
          anchor.distance < starts[i - 1].distance)
    )
  ) {
    return null;
  }
  return {
    version: 1,
    signature: checkpoint.signature,
    index: checkpoint.index as number,
    segmentStarts: starts.map((anchor) => ({ ...anchor })),
  };
}

export function validateSessionPlayerCheckpoint(
  value: unknown,
  segments: readonly SessionSegment[],
  elapsed: number,
  distance: number,
  distanceMode: SessionDistanceMode = "gps"
): SessionPlayerCheckpoint | null {
  const checkpoint = parseSessionPlayerCheckpoint(value);
  if (
    !checkpoint ||
    !segments.length ||
    checkpoint.index > segments.length ||
    checkpoint.signature !== sessionPlayerSignature(segments, distanceMode) ||
    !Number.isFinite(elapsed) ||
    !Number.isFinite(distance) ||
    checkpoint.segmentStarts.some(
      (anchor) => anchor.elapsed > elapsed || anchor.distance > distance
    )
  ) {
    return null;
  }
  return checkpoint;
}

/** Where a resumed run's session stands, and whether that is known. */
export interface ResumePlace {
  readonly checkpoint: SessionPlayerCheckpoint;
  /** False for a place worked out from the run's totals: its steps are close
   *  to where they were, and too rough to judge the session's pace by. */
  readonly exact: boolean;
}

/**
 * The session's place for a run being resumed, so its coaching always
 * carries on: the place saved with the run or, without one that can be
 * read, the step an even pace over the run so far would be in. A run closed
 * in its first second has no saved place and is at its first step; it used
 * to be offered back only "without coaching" (owner, 30 December 2026).
 *
 * A saved place a little past the run's own totals is held to them: the
 * trace is stored rounded, so its distance can come back a metre short of a
 * step that had just begun.
 */
export function resumePlace(
  saved: unknown,
  segments: readonly SessionSegment[],
  elapsed: number,
  distance: number,
  distanceMode: SessionDistanceMode = "gps"
): ResumePlace {
  const signature = sessionPlayerSignature(segments, distanceMode);
  const read = parseSessionPlayerCheckpoint(saved);
  if (read && read.signature === signature && read.index <= segments.length) {
    return {
      exact: true,
      checkpoint: {
        ...read,
        segmentStarts: read.segmentStarts.map((anchor) => ({
          elapsed: Math.min(anchor.elapsed, elapsed),
          distance: Math.min(anchor.distance, distance),
        })),
      },
    };
  }

  // Under a second in, there is no pace to go by yet.
  const metresPerSecond = elapsed >= 1 ? distance / elapsed : 0;
  const segmentStarts: SessionAnchor[] = [{ elapsed: 0, distance: 0 }];
  let at = 0;
  for (const { target } of segments) {
    if (target.kind === "duration") at += Math.max(0, target.seconds);
    else if (target.meters > 0) at += target.meters / metresPerSecond;
    if (at > elapsed) break;
    segmentStarts.push({
      elapsed: at,
      distance: Math.min(distance, at * metresPerSecond),
    });
  }
  const index = segmentStarts.length - 1;
  return {
    exact: index === 0,
    checkpoint: { version: 1, signature, index, segmentStarts },
  };
}
