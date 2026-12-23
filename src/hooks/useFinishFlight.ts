import { useCallback, useEffect, useState } from "react";
import {
  FINISH_FLIGHT_WAIT_MS,
  markFlown,
  opensOnFlight,
  type FinishFlightFacts,
} from "@/lib/finishFlight";

/** waiting: the stage is up and the route's map is loading. flying: the
 *  map is ready, and the flight or its last frame is on screen. over: the
 *  finish screen, for good. */
export type FinishFlightPhase = "waiting" | "flying" | "over";

/**
 * The flight a run's finish opens on. Decided once, as the screen opens
 * (`opensOnFlight`); from "waiting" it either flies, when the map says it
 * is ready in time, or gives way to the finish, and it never comes back.
 */
export function useFinishFlight(factsAtOpen: () => FinishFlightFacts | null): {
  phase: FinishFlightPhase;
  onReady: () => void;
  end: () => void;
} {
  const [finishedAt] = useState(() => {
    const facts = factsAtOpen();
    return facts && opensOnFlight(facts) ? (facts.finishedAt ?? null) : null;
  });
  const [phase, setPhase] = useState<FinishFlightPhase>(
    finishedAt === null ? "over" : "waiting"
  );

  useEffect(() => {
    if (finishedAt !== null) markFlown(finishedAt);
  }, [finishedAt]);

  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setTimeout(() => setPhase("over"), FINISH_FLIGHT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const onReady = useCallback(
    () => setPhase((now) => (now === "waiting" ? "flying" : now)),
    []
  );
  const end = useCallback(() => setPhase("over"), []);
  return { phase, onReady, end };
}
