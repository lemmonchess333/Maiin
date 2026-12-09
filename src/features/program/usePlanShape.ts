/**
 * The plan's shape for a screen (Train's strip, Your plan's chart): the
 * outline at once, and the weeks' figures once they are worked out.
 *
 * `planShape` walks the rollover a week at a time and costs about 50 ms
 * for a 16-week race block (measured warm in Node), so it never runs in a
 * render: the layout (`planShapeLayout`, cheap) lays the picture out on
 * the first paint, and the walk is loaded from its own chunk and run once
 * the frame has painted. What it
 * returns is kept for the session against the plan, the profile, the day
 * and the runs read, so a screen opened again, or the other screen, draws
 * it at once. A new plan or profile (a session saved, a setting changed)
 * is a new object, and works the weeks out again.
 */
import { useEffect, useMemo, useReducer } from "react";
import type { UserProfile } from "@/lib/auth";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import {
  planShapeLayout,
  type PlanShape,
  type PlanShapeInput,
  type PlanShapeOutline,
} from "./planShapeLayout";
import type { ProgramState } from "./programTypes";

/** Each object's number, for the key: a plan or a profile read again is a
 *  new object, so it misses. */
const ids = new WeakMap<object, number>();
let nextId = 1;
const idOf = (value: object | null | undefined): number => {
  if (!value) return 0;
  let id = ids.get(value);
  if (id === undefined) {
    id = nextId++;
    ids.set(value, id);
  }
  return id;
};

/** The weeks worked out, by plan, then by profile, day and runs. */
const shapes = new WeakMap<
  ProgramState,
  WeakMap<UserProfile, Map<string, PlanShape | null>>
>();

function keyOf(input: PlanShapeInput): string {
  return `${input.today}|${input.recentLayoff}|${idOf(input.recentRuns)}`;
}

/** The weeks for these inputs if worked out already; undefined if not. */
function remembered(input: PlanShapeInput): PlanShape | null | undefined {
  if (!input.programState) return null;
  return shapes.get(input.programState)?.get(input.profile)?.get(keyOf(input));
}

function remember(input: PlanShapeInput, shape: PlanShape | null): void {
  const state = input.programState;
  if (!state) return;
  let byProfile = shapes.get(state);
  if (!byProfile) {
    byProfile = new WeakMap();
    shapes.set(state, byProfile);
  }
  let byKey = byProfile.get(input.profile);
  if (!byKey) {
    byKey = new Map();
    byProfile.set(input.profile, byKey);
  }
  byKey.set(keyOf(input), shape);
}

export interface PlanShapeView {
  /** The picture's weeks as the calendar places them; null where there is
   *  no picture to draw. */
  outline: PlanShapeOutline | null;
  /** The weeks with their figures; null until worked out, and null where
   *  the walk finds nothing to draw (every week plans nothing). */
  shape: PlanShape | null;
  /** The figures are still being worked out. */
  pending: boolean;
}

export function usePlanShape({
  profile,
  programState,
  recentLayoff,
  recentRuns,
  today,
}: {
  profile: UserProfile | null | undefined;
  programState: ProgramState | null | undefined;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null | undefined;
  /** Local "YYYY-MM-DD" (`useLocalDateKey`). */
  today: string;
}): PlanShapeView {
  const input = useMemo<PlanShapeInput | null>(
    () =>
      profile && programState
        ? {
            profile,
            programState,
            recentLayoff,
            recentRuns: recentRuns ?? null,
            today,
          }
        : null,
    [profile, programState, recentLayoff, recentRuns, today]
  );
  const outline = useMemo(
    () => (input ? (planShapeLayout(input)?.outline ?? null) : null),
    [input]
  );
  const [, worked] = useReducer((n: number) => n + 1, 0);
  const known = input && outline ? remembered(input) : null;
  const waiting = !!input && !!outline && known === undefined;

  useEffect(() => {
    if (!waiting || !input) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After the frame that draws the outline has painted. The walk is in
    // its own chunk: the rollover and the race generator it runs are only
    // the engine's elsewhere.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        void import("./planShape").then(({ planShape }) => {
          if (cancelled) return;
          if (remembered(input) === undefined)
            remember(input, planShape(input));
          worked();
        });
      }, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [waiting, input]);

  return { outline, shape: known ?? null, pending: waiting };
}
