import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { logger } from "@/lib/logger";
import { subscribeProgramState } from "@/lib/programStateStore";
import { homeProgramSnapshot } from "./homeProgramSnapshot";
import { runModeWithPlan } from "./programMaintenance";
import { fetchRecentRuns } from "./fetchRecentLayoff";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import type { ProgramState } from "./programTypes";
import type { ProgramController } from "./HomeProgramController";

type ControllerComponent = ComponentType<{
  publish: (value: ProgramController) => void;
}>;
type Actions = Pick<
  ProgramController,
  | "overrideRunDay"
  | "markManualComplete"
  | "skipRunDay"
  | "skipWorkoutDay"
  | "restoreRunDay"
  | "restoreWorkoutDay"
  | "moveRunDay"
  | "carryRunToMonday"
  | "undoCarriedRun"
  | "dismissFellBehindPrompt"
  | "realignRacePlan"
  | "setRaceEasy"
  | "returnToStage"
  | "easeBackIn"
  | "applyDeloadWeek"
  | "revertDeloadWeek"
>;

/**
 * How long Home waits for the plan's upkeep (a rollover, a race week, a
 * build) before it draws the stored plan instead. The engine acts only on
 * the server's copy, so with no connection its upkeep never finishes: at
 * every new week's first open in a gym basement Home held a grey card
 * where the session goes, indefinitely. After this long, or at once when
 * the phone says it is offline, the upkeep counts as failed until it
 * finishes, and the plan the phone has is drawn.
 */
export const HOME_MAINTENANCE_PATIENCE_MS = 5000;

export function useHomeProgram() {
  const { user, profile } = useAuth();
  const uid = user?.uid;
  /**
   * Today, as the app sees it, moving on while the app stays open and when
   * a phone brings it back (`useLocalDateKey`). Whether the plan needs the
   * engine depends on the day as much as on the document: a plan on last
   * week needs its rollover, and only the engine rolls it. Asked only when
   * the document changed, an app left open on Home over the weekend came
   * back on Monday with last week's plan, and kept it until something else
   * loaded the engine.
   */
  const today = useLocalDateKey();
  const [snapshot, setSnapshot] = useState<{
    uid: string;
    programState: ProgramState | null;
    needsMaintenance: boolean;
    sessionPending: boolean;
  } | null>(null);
  const [loadedController, setController] = useState<{
    uid: string;
    component: ControllerComponent;
  } | null>(null);
  const [layoff, setLayoff] = useState<{
    uid: string;
    value: LayoffClass;
    /** The runs it was read from: the welcome-back sheet weighs the race
     *  against the plan they build (`raceLongRunReach`). */
    runs: DatedRun[] | null;
  } | null>(null);
  /** The account whose missing programme could not be built. */
  const [buildFailed, setBuildFailed] = useState<string | null>(null);
  /** The account whose plan upkeep (a build, a rollover, a race week)
   *  failed, as opposed to still being under way. */
  const [maintenanceFailed, setMaintenanceFailed] = useState<string | null>(
    null
  );
  /** Counts the person's own retries: each reads the plan again and starts
   *  the engine afresh. */
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const api = useRef<{ uid: string; value: ProgramController } | null>(null);
  const pending = useRef<
    {
      resolve: (value: ProgramController) => void;
      reject: (error: Error) => void;
    }[]
  >([]);
  const alive = useRef(false);
  const importing = useRef<Promise<void> | null>(null);

  useEffect(() => {
    alive.current = true;
    const requests = pending.current;
    return () => {
      alive.current = false;
      if (api.current?.uid === uid) api.current = null;
      importing.current = null;
      requests
        .splice(0)
        .forEach(({ reject }) =>
          reject(new Error("Account or page changed. Try again."))
        );
    };
  }, [uid]);
  const publish = useCallback(
    (value: ProgramController) => {
      if (!uid || auth.currentUser?.uid !== uid) return;
      api.current = { uid, value };
      // Act on the server's copy, not the cached one the engine paints
      // first: a write built on a stale cache is refused.
      if (value.readiness !== "pending") {
        pending.current.splice(0).forEach(({ resolve, reject }) => {
          if (value.readiness === "ready" && value.programState) resolve(value);
          else reject(new Error("Couldn’t load your programme. Try again."));
        });
      }
    },
    [uid]
  );
  const prepare = useCallback(async () => {
    if (!uid || auth.currentUser?.uid !== uid || !alive.current)
      throw new Error("Account changed");
    if (!importing.current) {
      importing.current = import("./HomeProgramController")
        .then((module) => {
          if (alive.current && auth.currentUser?.uid === uid)
            setController({ uid, component: module.default });
        })
        .catch((error) => {
          importing.current = null;
          throw error;
        });
    }
    await importing.current;
    if (!alive.current || auth.currentUser?.uid !== uid)
      throw new Error("Account changed");
    if (
      api.current?.uid === uid &&
      api.current.value.readiness === "ready" &&
      api.current.value.programState
    )
      return api.current.value;
    return new Promise<ProgramController>((resolve, reject) =>
      pending.current.push({ resolve, reject })
    );
  }, [uid]);

  useEffect(() => {
    if (!uid || !profile) return;
    let active = true;
    let hasPlan = false;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const stopWaiting = () => {
      if (waiting !== undefined) clearTimeout(waiting);
      waiting = undefined;
    };
    const stop = subscribeProgramState(
      uid,
      (value) => {
        if (!active) return;
        // An empty cache is not proof that a new programme needs generating.
        if (!value.exists && value.fromCache) return;
        const read = homeProgramSnapshot(value.data, profile, today);
        hasPlan = !!read.programState;
        setSnapshot({ uid, ...read });
        if (!read.needsMaintenance) {
          // The upkeep is done: whatever it was waiting on came through.
          stopWaiting();
          setMaintenanceFailed((failed) => (failed === uid ? null : failed));
          return;
        }
        /* The wait is on the upkeep, not only on the engine: an engine that
           has read the server's copy can still fail to write the rolled
           week (the verify rig has no Functions, and Home sat grey there
           too), and until a snapshot says the plan is current the stored
           one is all Home has. */
        if (waiting === undefined) {
          const offline =
            typeof navigator !== "undefined" && navigator.onLine === false;
          waiting = setTimeout(
            () => {
              waiting = undefined;
              if (!active) return;
              logger.warn("Home programme maintenance still waiting");
              setMaintenanceFailed(uid);
              if (!hasPlan) setBuildFailed(uid);
            },
            offline ? 0 : HOME_MAINTENANCE_PATIENCE_MS
          );
        }
        // Ready is not done: only a current snapshot (above) clears a
        // failure, so the hero does not go back to grey while the engine
        // writes.
        void prepare().then(
          () => undefined,
          (error) => {
            stopWaiting();
            logger.warn("Home programme maintenance pending", error);
            if (!active) return;
            setMaintenanceFailed(uid);
            if (!read.programState) setBuildFailed(uid);
          }
        );
      },
      (error) => {
        if (active) {
          setSnapshot({
            uid,
            programState: null,
            needsMaintenance: false,
            sessionPending: false,
          });
          logger.warn("Home programme read failed", error);
        }
      }
    );
    return () => {
      active = false;
      stopWaiting();
      stop();
    };
    // On a new day, and on a retry, the listener starts again, and its
    // first snapshot asks the question afresh.
  }, [uid, profile, prepare, today, attempt]);

  /* A retry leaves the failure standing until a current plan clears it, so
     what Home drew from the stored plan stays up while it runs. */
  const retry = useCallback(() => {
    api.current = null;
    setRetrying(true);
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!retrying) return;
    const done = setTimeout(
      () => setRetrying(false),
      HOME_MAINTENANCE_PATIENCE_MS
    );
    return () => clearTimeout(done);
  }, [retrying]);
  // Run24 (3): free running holding a plan with no race date is a plan
  // here, whose weeks are read with the runs (a run's "Why this run").
  const runMode = runModeWithPlan(
    profile,
    snapshot && snapshot.uid === uid ? snapshot.programState : null
  );
  useEffect(() => {
    if (!uid || runMode === "freeform") return;
    let active = true;
    // Read again for each new day, as the engine reads it: the fell-behind
    // sheet's words have to match what its button will build.
    void fetchRecentRuns(uid, today).then(({ layoff: value, runs }) => {
      if (active) setLayoff({ uid, value, runs });
    });
    return () => {
      active = false;
    };
  }, [uid, runMode, today]);

  function action<K extends keyof Actions>(name: K) {
    return async (
      ...args: Parameters<Actions[K]>
    ): Promise<Awaited<ReturnType<Actions[K]>>> => {
      const controller = await prepare();
      if (auth.currentUser?.uid !== uid) throw new Error("Account changed");
      const method = controller[name] as (
        ...values: Parameters<Actions[K]>
      ) => ReturnType<Actions[K]>;
      return (await method(...args)) as Awaited<ReturnType<Actions[K]>>;
    };
  }
  const Controller =
    loadedController && loadedController.uid === uid
      ? loadedController.component
      : null;
  const current = snapshot && snapshot.uid === uid ? snapshot : null;
  return {
    programState: current ? current.programState : null,
    // A missing programme is built as soon as the server confirms it is
    // missing, so until the built one arrives this is still loading: Home
    // said "Today is a lifting day, but no workout is linked" for the
    // second the build took. A build that fails ends it, and Home shows
    // what it can without a plan.
    loading:
      !!uid &&
      (!current ||
        (!current.programState &&
          current.needsMaintenance &&
          buildFailed !== uid)),
    /** True while the engine's upkeep can still change today's session: a
     *  rollover, or a week to build. Not while it only stores the plan's
     *  shape (`homeProgramSnapshot`). */
    sessionPending: !!uid && !!current?.sessionPending,
    /** The plan's upkeep failed, or has not finished within
     *  `HOME_MAINTENANCE_PATIENCE_MS` (at once when offline); it clears if
     *  the upkeep then finishes. While it is under way, and not yet that
     *  long, this is false, and a week it is still building reads as
     *  loading. */
    maintenanceFailed: !!uid && maintenanceFailed === uid,
    recentLayoff:
      layoff && layoff.uid === uid ? layoff.value : ("none" as LayoffClass),
    /** The runs the layoff was read from, this account's only. */
    recentRuns: layoff && layoff.uid === uid ? layoff.runs : null,
    /** Reads the plan and runs its upkeep again; `retrying` for as long as
     *  Home would wait on the first try. */
    retry,
    retrying,
    controller: Controller ? (
      <Controller key={`${uid}:${attempt}`} publish={publish} />
    ) : null,
    overrideRunDay: action("overrideRunDay"),
    markManualComplete: action("markManualComplete"),
    skipRunDay: action("skipRunDay"),
    skipWorkoutDay: action("skipWorkoutDay"),
    restoreRunDay: action("restoreRunDay"),
    restoreWorkoutDay: action("restoreWorkoutDay"),
    moveRunDay: action("moveRunDay"),
    carryRunToMonday: action("carryRunToMonday"),
    undoCarriedRun: action("undoCarriedRun"),
    dismissFellBehindPrompt: action("dismissFellBehindPrompt"),
    realignRacePlan: action("realignRacePlan"),
    setRaceEasy: action("setRaceEasy"),
    returnToStage: action("returnToStage"),
    easeBackIn: action("easeBackIn"),
    // The weekly review's lighter week and its undo (App1 Q36), Train's
    // commands.
    applyDeloadWeek: action("applyDeloadWeek"),
    revertDeloadWeek: action("revertDeloadWeek"),
  };
}
